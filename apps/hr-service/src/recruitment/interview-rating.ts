/** Pure rating helpers for interviews. Ratings are whole numbers from 1 to 5. */

export const MAX_INTERVIEW_RATING = 5;

/** The mean of the ratings that were given, to one decimal place, or null when none were. */
export function averageRating(
  ratings: ReadonlyArray<number | null | undefined>,
): number | null {
  const given = ratings.filter(
    (rating): rating is number => typeof rating === 'number',
  );
  if (given.length === 0) return null;
  const mean = given.reduce((sum, rating) => sum + rating, 0) / given.length;
  return Math.round(mean * 10) / 10;
}

/** A rating out of 5 as a whole-number percentage. */
export function ratingToPercent(rating: number): number {
  return Math.round((rating / MAX_INTERVIEW_RATING) * 100);
}
