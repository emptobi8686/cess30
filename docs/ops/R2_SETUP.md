# Tutorial files: Cloudflare R2 setup

Once the four variables below exist, every new tutorial upload (MP4 videos and PDFs) is stored in
Cloudflare R2. Downloads from R2 are free, so students reading and watching do not use the
Supabase plan's monthly bandwidth (about 5 GB on the free plan, shared with the whole site).

Before R2 is set up, "Upload a video" shows as unavailable and PDFs go to the private Supabase
bucket `tutorial-files`. Each file records where it is stored, so PDFs uploaded before R2 keep
working afterwards; to move one to R2, withdraw it, move it back to drafts, upload the file again
and publish. Video links work either way.

## What R2 does and does not do

- It stores each file exactly as the tutor uploaded it and delivers it to students.
- It does **not** transcode. There is one quality, not several. Ask tutors to export 720p MP4
  (H.264 video, AAC audio) so it plays well on mobile data.
- Access is through **signed URLs** made on the server: an upload URL valid for 15 minutes and a
  viewing URL valid for 1 hour (PDFs) or 4 hours (videos). Anyone holding a signed URL can use it until it expires; it is
  not single-use. The bucket itself stays private.

## Steps (Cloudflare dashboard)

1. **R2 → Create bucket.** Name it, for example, `blueprint-tutorial-videos`. Leave public access off.
2. **Bucket → Settings → CORS policy.** Browsers upload and play directly from R2, so allow the
   site's origin:

   ```json
   [
     {
       "AllowedOrigins": ["https://cess30.vercel.app"],
       "AllowedMethods": ["GET", "PUT", "HEAD"],
       "AllowedHeaders": ["content-type", "range"],
       "ExposeHeaders": ["content-length", "content-range", "accept-ranges"],
       "MaxAgeSeconds": 3600
     }
   ]
   ```

   Add any other domain the site is served from (a custom domain, `http://localhost:3000` for
   local testing).
3. **R2 → Manage API tokens → Create API token.** Permission: *Object Read & Write*, limited to
   this one bucket. Copy the Access Key ID and Secret Access Key (shown once).
4. **Optional, recommended:** Bucket → Settings → Object lifecycle rules: abort incomplete
   multipart uploads after 1 day. Tutors who close the page mid-upload can leave an unused object
   behind; a periodic review of objects not referenced by any tutorial keeps storage tidy.

## Vercel environment variables (Production, and Preview if wanted)

| Name | Value |
| --- | --- |
| `R2_ACCOUNT_ID` | Your Cloudflare account ID (32 hex characters, on the R2 overview page) |
| `R2_ACCESS_KEY_ID` | From step 3 |
| `R2_SECRET_ACCESS_KEY` | From step 3. Server-only: never prefix with `NEXT_PUBLIC_`. |
| `R2_BUCKET` | The bucket name from step 1 |

Then **redeploy**. The Content-Security-Policy that lets browsers reach R2 is built at build
time from `R2_ACCOUNT_ID`, so a new deployment is required after adding the variables.

## Checking it works

1. Sign in as a tutor → Tutorials → Add material → Upload a video. The option is now enabled.
2. Upload a short MP4: the progress bar runs, then "Uploaded and checked".
3. Publish, then open it as a student at that level: it plays in the page, and reopening resumes.
4. Do the same with a PDF: it opens in the in-app reader, pages turn, and Download saves it.
4. If the upload fails with "The upload was interrupted", check the CORS origin first.
