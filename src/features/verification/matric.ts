/**
 * Level-200 matric numbers: 9 digits starting 250402 or 260402. The database (058) verifies these
 * automatically and places the student at level 200; this copy is for wording only.
 */
export const LEVEL_200_MATRIC = /^(250402|260402)[0-9]{3}$/;

export function isLevel200Matric(matric: string): boolean {
  return LEVEL_200_MATRIC.test(matric.trim());
}

export function matricSavedMessage(status: string | null | undefined): string {
  return status === "verified"
    ? "Matriculation number saved. You're verified as a level 200 student."
    : "Matriculation number saved. Your profile is pending administrator review.";
}
