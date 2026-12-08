/** Instructions sent to the model with the PDF. Plain functions so tests can read them. */

export function outlinePrompt(pageCount: number): string {
  return [
    `This PDF is course material for university civil engineering students. It has ${pageCount} pages.`,
    "List its chapters or main sections in reading order, using the table of contents if there is one.",
    "For each, give the title and the first and last PDF page it covers.",
    `Page numbers are positions in this PDF file, counting the first page as 1, from 1 to ${pageCount}; ignore the page numbers printed on the pages.`,
    "If the document has no clear chapters, return an empty list.",
  ].join("\n");
}

export function chapterPrompt(c: { title: string; firstPage: number; lastPage: number }): string {
  return [
    `Use only pages ${c.firstPage} to ${c.lastPage} of this PDF ("${c.title}"). Do not use anything outside the document.`,
    "Write study aids for university civil engineering students:",
    "- concepts: 5 to 10 key concepts, each with a one or two sentence summary.",
    "- questions: 10 to 15 multiple-choice questions with four options and exactly one correct option.",
    "  correct_index is the position of the correct option, counting from 0. The explanation says why it is correct.",
    "  difficulty is easy, medium or hard. Mix recall and understanding; avoid trick questions and 'all of the above'.",
    "  Set involves_calculation to true when finding the answer needs arithmetic or a formula.",
    "- flashcards: 10 to 15 cards, a short prompt on the front and the answer on the back.",
    `Every item has a source_page: the PDF page (counting the first page as 1, between ${c.firstPage} and ${c.lastPage}) it comes from.`,
  ].join("\n");
}
