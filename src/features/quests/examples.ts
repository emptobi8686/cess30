/**
 * Example quests a course rep or admin can start from. Choosing one only fills the form; nothing
 * is saved until they press Create quest, and every field can be changed first.
 */
export type QuestExample = { title: string; description: string; xp: number };

export const QUEST_EXAMPLES: QuestExample[] = [
  {
    title: "Solve a past exam question",
    description: "Pick one past exam question from this course and solve it by hand, showing every step and unit. Upload a clear photo or PDF of your working.",
    xp: 50,
  },
  {
    title: "Site visit report",
    description: "Visit a construction site with permission and safety gear. Upload a one-page report with two photos: what is being built, one structural element you saw and how it carries load.",
    xp: 100,
  },
  {
    title: "Levelling field book check",
    description: "Upload a photo of a completed levelling field book page from your surveying practical, with the rise and fall (or height of collimation) arithmetic check shown.",
    xp: 60,
  },
  {
    title: "Teach a topic in 3 minutes",
    description: "Explain one topic from this week's lectures (for example, drawing a shear force diagram) in a short video or a one-page handout, as if teaching a classmate. Upload it or share a link.",
    xp: 80,
  },
  {
    title: "Lab report before the deadline",
    description: "Submit your report for this week's laboratory practical before the due date. Include the aim, results table, a graph where needed and a short conclusion. Upload it as a PDF.",
    xp: 40,
  },
  {
    title: "Study group session",
    description: "Hold a one-hour study session with at least two classmates on a topic from this course. Upload a photo of the notes you made together and list the topics you covered.",
    xp: 40,
  },
  {
    title: "Model a beam in software",
    description: "Model a simply supported beam with one point load and one distributed load in any structural analysis software you can use. Upload a screenshot of the bending moment diagram and the maximum moment.",
    xp: 70,
  },
  {
    title: "Attend a professional talk",
    description: "Attend a seminar or student chapter talk on civil engineering (for example, by NICE or ASCE). Upload a photo from the event and five lines on what you learnt.",
    xp: 50,
  },
];
