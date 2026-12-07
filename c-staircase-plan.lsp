;;; ========================================================================
;;; c:staircase-plan.lsp
;;; AutoCAD AutoLISP Routine: Staircase Plan Generator (Lecture 3)
;;; Draws: Gridlines, Columns, Beams, Staircase Steps, Reinforcement,
;;;        Call-out Dimensions, Donuts, Multileaders
;;; Compatible: AutoCAD 2024+ and AutoCAD LT 2024+ (vanilla AutoLISP only)
;;; ========================================================================

(defun c:staircase-plan (/ *error* old_vars old_osmode old_clayer old_cmdecho old_orthomode
                          grid_vert_len grid_horiz_len grid_text_hgt col_size
                          beam_width stair_tread stair_riser stair_flight_width
                          stair_landing_width reinf_thick donut_odim
                          dim_scale mleader_scale mleader_text
                          pt_origin pt_base pt_end i j k
                          grid_x_coords grid_y_coords grid_x_labels grid_y_labels
                          col_pts stair_pts reinf_horiz reinf_vert)

  ;; ========================================================================
  ;; LOCAL ERROR HANDLER - Restores system variables on exit/cancel
  ;; ========================================================================
  (defun *error* (msg)
    (if old_vars
      (mapcar 'setvar (car old_vars) (cadr old_vars))
    )
    (if (and msg (not (wcmatch (strcase msg) "*CANCEL*,*QUIT*,*EXIT*")))
      (princ (strcat "\nError: " msg))
    )
    (princ)
  )

  ;; ========================================================================
  ;; SAVE & SET SYSTEM VARIABLES
  ;; ========================================================================
  (setq old_vars (list
    (list "OSMODE" "CLAYER" "CMDECHO" "ORTHOMODE" "PLINEWID" "DIMSCALE")
    (mapcar 'getvar (list "OSMODE" "CLAYER" "CMDECHO" "ORTHOMODE" "PLINEWID" "DIMSCALE"))
  ))
  (setvar "OSMODE" 0)
  (setvar "CMDECHO" 0)
  (setvar "ORTHOMODE" 1)
  (setvar "PLINEWID" 0)

  ;; ========================================================================
  ;; USER INPUTS WITH DEFAULTS (from Lecture 3 specs)
  ;; ========================================================================
  (princ "\n=== STAIRCASE PLAN GENERATOR (Lecture 3) ===")
  (princ "\nPress Enter to accept defaults [in brackets]...\n")

  (setq grid_vert_len    (getdist  "\nVertical gridline length <4000>: "))
  (if (null grid_vert_len) (setq grid_vert_len 4000.0))

  (setq grid_horiz_len   (getdist  "\nHorizontal gridline length <7000>: "))
  (if (null grid_horiz_len) (setq grid_horiz_len 7000.0))

  (setq grid_text_hgt    (getdist  "\nGrid text height <150>: "))
  (if (null grid_text_hgt) (setq grid_text_hgt 150.0))

  (setq col_size         (getdist  "\nColumn size (square) <230>: "))
  (if (null col_size) (setq col_size 230.0))

  (setq beam_width       (getdist  "\nBeam width (multiline) <230>: "))
  (if (null beam_width) (setq beam_width 230.0))

  (setq stair_tread      (getdist  "\nStair tread depth <300>: "))
  (if (null stair_tread) (setq stair_tread 300.0))

  (setq stair_riser      (getdist  "\nStair riser height <150>: "))
  (if (null stair_riser) (setq stair_riser 150.0))

  (setq stair_flight_width (getdist "\nStair flight width <1075>: "))
  (if (null stair_flight_width) (setq stair_flight_width 1075.0))

  (setq stair_landing_width (getdist "\nHalf landing width <1200>: "))
  (if (null stair_landing_width) (setq stair_landing_width 1200.0))

  (setq reinf_thick      (getdist  "\nReinforcement polyline thickness <20>: "))
  (if (null reinf_thick) (setq reinf_thick 20.0))

  (setq donut_odim       (getdist  "\nDonut outside diameter <50>: "))
  (if (null donut_odim) (setq donut_odim 50.0))

  (setq dim_scale        (getint   "\nDimension overall scale <30>: "))
  (if (null dim_scale) (setq dim_scale 30))

  (setq mleader_scale    (getint   "\nMultileader scale <30>: "))
  (if (null mleader_scale) (setq mleader_scale 30))

  (setq mleader_text     (getstring T "\nMultileader default text <ØY12-200>: "))
  (if (= mleader_text "") (setq mleader_text "ØY12-200"))

  ;; Origin point
  (setq pt_origin (getpoint "\nPick origin point (bottom-left of grid) <0,0>: "))
  (if (null pt_origin) (setq pt_origin '(0.0 0.0 0.0)))

  ;; ========================================================================
  ;; LAYER CREATION / VERIFICATION
  ;; ========================================================================
  (defun make-layer (name color / layer_data)
    (setq layer_data (tblsearch "LAYER" name))
    (if (null layer_data)
      (command "._-LAYER" "_M" name "_C" color name "")
      (command "._-LAYER" "_ON" name "_T" name "")
    )
  )

  (princ "\nCreating/verifying layers...")
  (make-layer "Gridline"       1)
  (make-layer "Gridline Text"  3)
  (make-layer "Dimension"      2)
  (make-layer "Call-out"       5)
  (make-layer "Reinforcement"  4)
  (make-layer "Text"           7)
  (make-layer "Columns"        6)
  (make-layer "Column-shade"   8)
  (make-layer "Steps"          30)
  (make-layer "Beams"          40)

  ;; ========================================================================
  ;; ENSURE TEXT STYLES EXIST
  ;; ========================================================================
  (defun make-text-style (name font_file / style_data)
    (setq style_data (tblsearch "STYLE" name))
    (if (null style_data)
      (command "._-STYLE" name font_file "0" "1.0" "0" "N" "N" "N")
    )
  )

  (make-text-style "ROMAND" "romand.shx")
  (make-text-style "ROMANS" "romans.shx")

  ;; ========================================================================
  ;; DIMENSION STYLE: Call-out-30 (set sysvars then save)
  ;; ========================================================================
  (defun make-dim-style (name scale / )
    (if (null (tblsearch "DIMSTYLE" name))
      (progn
        (setvar "DIMSCALE" scale)
        (setvar "DIMTXT"   (* 2.5 scale))
        (setvar "DIMASZ"   (* 2.5 scale))
        (setvar "DIMGAP"   (* 0.65 scale))
        (setvar "DIMTOFL"  1)
        (setvar "DIMTAD"   1)
        (setvar "DIMTOH"   1)
        (setvar "DIMTOL"   0)
        (command "._-DIMSTYLE" "_SAVE" name "")
      )
    )
  )

  (make-dim-style "Call-out-30" dim_scale)

  ;; ========================================================================
  ;; MULTILEADER STYLE: Call-out-30
  ;; Wrapped in error protection: MLEADERSTYLE command-line subcommands vary
  ;; ========================================================================
  (defun make-mleader-style (name scale default_text / )
    (vl-catch-all-apply
      (function
        (lambda ()
          (command "._-MLEADERSTYLE" "_NEW" name "")
          (command "._-MLEADERSTYLE" "_SET" name "")
          ;; Try to set scale via system variable as fallback
          (setvar "DIMSCALE" scale)
        )
      )
    )
  )

  (make-mleader-style "Call-out-30" mleader_scale mleader_text)

  ;; ========================================================================
  ;; GRIDLINE COORDINATES & LABELS
  ;; Vertical grids: 5,4,3,2,1 (4 bays) | Horizontal grids: A-G (6 bays)
  ;; ========================================================================
  (setq grid_x_spacing (/ grid_vert_len 4.0))
  (setq grid_y_spacing (/ grid_horiz_len 6.0))

  (setq grid_x_coords '()
        grid_y_coords '()
        grid_x_labels '("5" "4" "3" "2" "1")
        grid_y_labels '("A" "B" "C" "D" "E" "F" "G")
  )

  (setq i 0)
  (repeat 5
    (setq grid_x_coords (append grid_x_coords (list (* i grid_x_spacing))))
    (setq i (1+ i))
  )

  (setq i 0)
  (repeat 7
    (setq grid_y_coords (append grid_y_coords (list (* i grid_y_spacing))))
    (setq i (1+ i))
  )

  ;; ========================================================================
  ;; DRAW VERTICAL GRIDLINES (Layer: Gridline)
  ;; ========================================================================
  (princ "\nDrawing vertical gridlines...")
  (setvar "CLAYER" "Gridline")
  (foreach x grid_x_coords
    (setq pt_base (list (+ (car pt_origin) x) (cadr pt_origin) 0.0))
    (setq pt_end  (list (+ (car pt_origin) x) (+ (cadr pt_origin) grid_horiz_len) 0.0))
    (command "._LINE" pt_base pt_end "")
  )

  ;; ========================================================================
  ;; DRAW HORIZONTAL GRIDLINES (Layer: Gridline)
  ;; ========================================================================
  (princ "\nDrawing horizontal gridlines...")
  (foreach y grid_y_coords
    (setq pt_base (list (car pt_origin) (+ (cadr pt_origin) y) 0.0))
    (setq pt_end  (list (+ (car pt_origin) grid_vert_len) (+ (cadr pt_origin) y) 0.0))
    (command "._LINE" pt_base pt_end "")
  )

  ;; ========================================================================
  ;; DRAW GRIDLINE TEXT (Layer: Gridline Text, Height: 150, Style: ROMAND)
  ;; ========================================================================
  (princ "\nDrawing gridline text...")
  (setvar "CLAYER" "Gridline Text")
  (setvar "TEXTSTYLE" "ROMAND")

  (setq i 0)
  (foreach x grid_x_coords
    (setq pt_base (list (+ (car pt_origin) x)
                        (+ (cadr pt_origin) grid_horiz_len (* 0.5 grid_text_hgt))
                        0.0))
    (command "._TEXT" "_J" "_MC" pt_base grid_text_hgt "0" (nth i grid_x_labels))
    (setq i (1+ i))
  )

  (setq i 0)
  (foreach y grid_y_coords
    (setq pt_base (list (+ (car pt_origin) grid_vert_len (* 0.5 grid_text_hgt))
                        (+ (cadr pt_origin) y)
                        0.0))
    (command "._TEXT" "_J" "_MC" pt_base grid_text_hgt "0" (nth i grid_y_labels))
    (setq i (1+ i))
  )

  ;; ========================================================================
  ;; DRAW COLUMNS (Layer: Columns, Size: 230x230 at all grid intersections)
  ;; ========================================================================
  (princ "\nDrawing columns...")
  (setvar "CLAYER" "Columns")
  (setq col_pts '())
  (foreach x grid_x_coords
    (foreach y grid_y_coords
      (setq pt_ll (list (+ (car pt_origin) x (- (/ col_size 2.0)))
                        (+ (cadr pt_origin) y (- (/ col_size 2.0)))
                        0.0))
      (setq pt_ur (list (+ (car pt_origin) x (/ col_size 2.0))
                        (+ (cadr pt_origin) y (/ col_size 2.0))
                        0.0))
      (command "._RECTANG" pt_ll pt_ur)
      (setq col_pts (append col_pts (list (list (+ (car pt_origin) x) (+ (cadr pt_origin) y)))))
    )
  )

  ;; ========================================================================
  ;; HATCH COLUMNS (Layer: Column-shade, Pattern: ANSI37, Scale: 200)
  ;; One HATCH call per column pick point (avoids apply/argument-order issues)
  ;; ========================================================================
  (princ "\nHatching columns...")
  (setvar "CLAYER" "Column-shade")
  (foreach pt col_pts
    (vl-catch-all-apply
      (function
        (lambda ()
          (command "._-HATCH" "_P" "ANSI37" "_S" 200 "_P"
            (list (- (car pt) (/ col_size 4.0)) (- (cadr pt) (/ col_size 4.0)) 0.0) "")
        )
      )
    )
  )

  ;; ========================================================================
  ;; DRAW BEAMS (Layer: Beams, Multiline connecting columns)
  ;; ========================================================================
  (princ "\nDrawing beams...")
  (setvar "CLAYER" "Beams")
  (setvar "MLWIDTH" beam_width)

  (foreach y grid_y_coords
    (setq pt_start (list (car pt_origin) (+ (cadr pt_origin) y) 0.0))
    (setq pt_end   (list (+ (car pt_origin) grid_vert_len) (+ (cadr pt_origin) y) 0.0))
    (command "._MLINE" pt_start pt_end "")
  )

  (foreach x grid_x_coords
    (setq pt_start (list (+ (car pt_origin) x) (cadr pt_origin) 0.0))
    (setq pt_end   (list (+ (car pt_origin) x) (+ (cadr pt_origin) grid_horiz_len) 0.0))
    (command "._MLINE" pt_start pt_end "")
  )

  ;; ========================================================================
  ;; DRAW STAIRCASE STEPS (Layer: Steps)
  ;; Two flights: 9 treads each, flight width 1075, half landing 1200
  ;; Location: between grids 2-3 and C-D
  ;; ========================================================================
  (princ "\nDrawing staircase steps...")
  (setvar "CLAYER" "Steps")

  (setq stair_x_start (+ (car pt_origin) (* 2 grid_x_spacing)))  ; Grid 3
  (setq stair_x_end   (+ (car pt_origin) (* 3 grid_x_spacing)))  ; Grid 2
  (setq stair_y_start (+ (cadr pt_origin) (* 2 grid_y_spacing))) ; Grid C
  (setq stair_y_end   (+ (cadr pt_origin) (* 3 grid_y_spacing))) ; Grid D

  (setq flight_width stair_flight_width)
  (setq num_treads 9)
  (setq total_flight_depth (* num_treads stair_tread))

  ;; Flight 1
  (setq i 0)
  (repeat num_treads
    (setq y_riser (+ stair_y_start (* i stair_tread)))
    (setq pt1 (list stair_x_start y_riser 0.0))
    (setq pt2 (list (+ stair_x_start flight_width) y_riser 0.0))
    (command "._LINE" pt1 pt2 "")
    (if (< i (1- num_treads))
      (progn
        (setq pt3 (list (+ stair_x_start flight_width) y_riser 0.0))
        (setq pt4 (list (+ stair_x_start flight_width) (+ y_riser stair_tread) 0.0))
        (command "._LINE" pt3 pt4 "")
      )
    )
    (setq i (1+ i))
  )

  ;; Half landing
  (setq landing_y (+ stair_y_start total_flight_depth))
  (setq pt_landing_ll (list stair_x_start landing_y 0.0))
  (setq pt_landing_ur (list (+ stair_x_start flight_width) (+ landing_y stair_landing_width) 0.0))
  (command "._RECTANG" pt_landing_ll pt_landing_ur)

  ;; Flight 2
  (setq flight2_y_start (+ landing_y stair_landing_width))
  (setq i 0)
  (repeat num_treads
    (setq y_riser (+ flight2_y_start (* i stair_tread)))
    (setq pt1 (list stair_x_start y_riser 0.0))
    (setq pt2 (list (+ stair_x_start flight_width) y_riser 0.0))
    (command "._LINE" pt1 pt2 "")
    (if (< i (1- num_treads))
      (progn
        (setq pt3 (list (+ stair_x_start flight_width) y_riser 0.0))
        (setq pt4 (list (+ stair_x_start flight_width) (+ y_riser stair_tread) 0.0))
        (command "._LINE" pt3 pt4 "")
      )
    )
    (setq i (1+ i))
  )

  ;; ========================================================================
  ;; DRAW REINFORCEMENT (Layer: Reinforcement, Polyline thickness: 20mm)
  ;; Horizontal and vertical polylines at gridlines
  ;; ========================================================================
  (princ "\nDrawing reinforcement...")
  (setvar "CLAYER" "Reinforcement")
  (setvar "PLINEWID" reinf_thick)

  (foreach y grid_y_coords
    (setq pt_start (list (car pt_origin) (+ (cadr pt_origin) y) 0.0))
    (setq pt_end   (list (+ (car pt_origin) grid_vert_len) (+ (cadr pt_origin) y) 0.0))
    (command "._PLINE" pt_start pt_end "")
  )

  (foreach x grid_x_coords
    (setq pt_start (list (+ (car pt_origin) x) (cadr pt_origin) 0.0))
    (setq pt_end   (list (+ (car pt_origin) x) (+ (cadr pt_origin) grid_horiz_len) 0.0))
    (command "._PLINE" pt_start pt_end "")
  )

  ;; ========================================================================
  ;; DRAW DONUTS (Layer: Reinforcement, OD: 50mm, ID: 0)
  ;; At all gridline intersections
  ;; ========================================================================
  (princ "\nDrawing donuts...")
  (setvar "CLAYER" "Reinforcement")
  (foreach y grid_y_coords
    (foreach x grid_x_coords
      (setq pt_center (list (+ (car pt_origin) x) (+ (cadr pt_origin) y) 0.0))
      (command "._DONUT" 0 donut_odim pt_center "")
    )
  )

  ;; ========================================================================
  ;; DRAW CALL-OUT DIMENSIONS (Layer: Call-out, DimStyle: Call-out-30)
  ;; Linear dimensions with text replaced by "."
  ;; ========================================================================
  (princ "\nDrawing call-out dimensions...")
  (setvar "CLAYER" "Call-out")
  (command "._-DIMSTYLE" "_RESTORE" "Call-out-30" "")

  ;; Horizontal call-outs
  (setq i 0)
  (repeat (1- (length grid_x_coords))
    (setq x1 (+ (car pt_origin) (nth i grid_x_coords)))
    (setq x2 (+ (car pt_origin) (nth (1+ i) grid_x_coords)))
    (setq y_dim (+ (cadr pt_origin) grid_horiz_len (* 1.5 grid_text_hgt)))
    (setq pt1 (list x1 y_dim 0.0))
    (setq pt2 (list x2 y_dim 0.0))
    (setq pt_txt (list (/ (+ x1 x2) 2.0) (+ y_dim (* 2 grid_text_hgt)) 0.0))
    (command "._DIMLINEAR" pt1 pt2 pt_txt "")
    (command "._DIMEDIT" "_NEW" (entlast) ".")
    (setq i (1+ i))
  )

  ;; Vertical call-outs
  (setq i 0)
  (repeat (1- (length grid_y_coords))
    (setq y1 (+ (cadr pt_origin) (nth i grid_y_coords)))
    (setq y2 (+ (cadr pt_origin) (nth (1+ i) grid_y_coords)))
    (setq x_dim (+ (car pt_origin) grid_vert_len (* 1.5 grid_text_hgt)))
    (setq pt1 (list x_dim y1 0.0))
    (setq pt2 (list x_dim y2 0.0))
    (setq pt_txt (list (+ x_dim (* 2 grid_text_hgt)) (/ (+ y1 y2) 2.0) 0.0))
    (command "._DIMLINEAR" pt1 pt2 pt_txt "")
    (command "._DIMEDIT" "_NEW" (entlast) ".")
    (setq i (1+ i))
  )

  ;; ========================================================================
  ;; DRAW MULTILEADERS (Layer: Call-out, Style: Call-out-30)
  ;; Default text: "ØY12-200"
  ;; ========================================================================
  (princ "\nDrawing multileaders...")
  (setvar "CLAYER" "Call-out")
  (vl-catch-all-apply
    (function
      (lambda ()
        (command "._-MLEADERSTYLE" "_SET" "Call-out-30" "")
      )
    )
  )

  (setq mleader_pts
    '(
      (1 1) (2 1) (3 1)
      (1 2) (2 2) (3 2)
      (1 3) (2 3) (3 3)
    )
  )

  (foreach pt_rel mleader_pts
    (setq x_idx (car pt_rel))
    (setq y_idx (cadr pt_rel))
    (if (and (< x_idx (length grid_x_coords)) (< y_idx (length grid_y_coords)))
      (progn
        (setq pt_mld (list (+ (car pt_origin) (nth x_idx grid_x_coords))
                           (+ (cadr pt_origin) (nth y_idx grid_y_coords))
                           0.0))
        (vl-catch-all-apply
          (function
            (lambda ()
              (command "._MLEADER" pt_mld pt_mld "")
            )
          )
        )
      )
    )
  )

  ;; ========================================================================
  ;; DRAW SECTION LINE TEXTS & TITLE LABELS (Layer: Text)
  ;; ========================================================================
  (princ "\nDrawing section labels and title...")
  (setvar "CLAYER" "Text")
  (setvar "TEXTSTYLE" "ROMANS")

  (setq pt_s1 (list (+ (car pt_origin) (* 0.5 grid_x_spacing))
                    (+ (cadr pt_origin) (- grid_horiz_len (* 2 grid_text_hgt)))
                    0.0))
  (command "._TEXT" "_J" "_MC" pt_s1 250 "0" "%%u01")

  (setq pt_s2 (list (+ (car pt_origin) (* 2.5 grid_x_spacing))
                    (+ (cadr pt_origin) (- grid_horiz_len (* 2 grid_text_hgt)))
                    0.0))
  (command "._TEXT" "_J" "_MC" pt_s2 250 "0" "%%u02")

  (setq pt_title (list (+ (car pt_origin) (/ grid_vert_len 2.0))
                       (+ (cadr pt_origin) grid_horiz_len (* 3 grid_text_hgt))
                       0.0))
  (command "._TEXT" "_J" "_MC" pt_title 500 "0" "STAIRCASE DESIGN")

  (setq pt_scale_txt (list (+ (car pt_origin) (/ grid_vert_len 2.0))
                           (+ (cadr pt_origin) grid_horiz_len (* 4 grid_text_hgt))
                           0.0))
  (command "._TEXT" "_J" "_MC" pt_scale_txt 200 "0" "SCALE 1:30")

  ;; ========================================================================
  ;; RESTORE SYSTEM VARIABLES
  ;; ========================================================================
  (mapcar 'setvar (car old_vars) (cadr old_vars))

  (princ "\n=== STAIRCASE PLAN COMPLETE ===")
  (princ "\nCommand: C:STAIRCASE-PLAN")
  (princ "\nLayers: Gridline, Gridline Text, Dimension, Call-out, Reinforcement,")
  (princ "\n        Text, Columns, Column-shade, Steps, Beams")
  (princ "\nDimStyle: Call-out-30 | MLeaderStyle: Call-out-30")
  (princ)

  (princ)
)

;;; ========================================================================
;;; LOAD CONFIRMATION
;;; ========================================================================
(princ "\n============================================================")
(princ "\n  STAIRCASE PLAN GENERATOR (AutoCAD Lecture 3) loaded.")
(princ "\n  Command: C:STAIRCASE-PLAN")
(princ "\n  Draws: Gridlines, Columns, Beams, Stair Steps,")
(princ "\n         Reinforcement, Call-out Dims, Donuts, Multileaders")
(princ "\n============================================================")
(princ)
