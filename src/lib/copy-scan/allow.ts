// Strings copy-scan lets through: the reader's own words and Wendell's own. The source is scripts/copy-scan.allow;
// __tests__/scan.test.ts fails when the two drift. Edit the file, then run `python3 scripts/copy-scan.py --sync-allow`.
export const COPY_ALLOW: string[] = [
  "the book is done",
  "i wanted to start shipping copies to the people who backed it",
  "three days later they fired me",
  "this time, instead of working alone like i did on the book",
  "the job has not come, so the backers",
  "if you backed it, you are still waiting for your copy",
  "it is also a test. if what i wrote in the book works",
  "and i cannot do this alone, even though i keep trying",
  "make your own cultivator, and find the shape of the help that is yours to give",
  "i am a skilled coach in getting people unstuck",
  "’s job is to",
  "feel alive in my days again",
  "far from what matters",
  "it would not matter if i did"
]
