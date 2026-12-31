import type { Draft } from "./query";

export interface LetterDetails {
  contact: string;
  insured: string;
  signedBy: string;
}

const write = ({ contact, insured, signedBy }: LetterDetails, subject: string, paragraphs: (string | null)[]): Draft => ({
  subject: `${insured}: ${subject}`,
  text: [`Hi ${contact.split(/\s+/)[0]},`, ...paragraphs.filter((each) => each !== null), `Thank you,\n${signedBy}\nTarnfield Commercial Insurance`].join(
    "\n\n",
  ),
});

/**
 * The email that follows a decision. The person's own reason stays out of it, because it's written
 * for our record and can say things a broker shouldn't read. They can add to the text before it goes.
 */
export const draftDecision = (kind: "quote" | "decline", conditions: string | null, details: LetterDetails): Draft =>
  kind === "quote"
    ? write(details, "we'd like to quote", [
        `Thank you for sending ${details.insured}. We've finished our review, and we'd like to offer a quote.`,
        conditions && `It depends on the following: ${conditions}`,
        "This email doesn't start any cover. The full quote, with its price and terms, will follow separately.",
      ])
    : write(details, "our decision", [
        `Thank you for sending ${details.insured}. We've finished our review, and we're not able to offer a quote for it.`,
        "If anything about the business changes, you're welcome to send it to us again.",
      ]);

/** An underwriter's question for the broker. It's written for a colleague, so the assistant checks the wording before it goes. */
export const draftQuestion = (questions: string, details: LetterDetails, /** Smaller details to ask for at the same time. */ also: readonly string[] = []): Draft =>
  write(details, "a question", [
    `We're reviewing ${details.insured}, and we need a little more information before we can decide:`,
    questions.trim(),
    ...(also.length ? ["If you have them, please also send:", also.map((item, index) => `${index + 1}. ${item}`).join("\n")] : []),
    "You can reply to this email with the answer or any documents that show it.",
  ]);

export const draftReminder = (details: LetterDetails): Draft =>
  write(details, "a reminder", [
    `We're still waiting for the details we asked for about ${details.insured}, and we can't finish our review without them.`,
    "If anything in our last email wasn't clear, reply to this one and we'll help.",
  ]);

export const draftComplete = (details: LetterDetails): Draft =>
  write(details, "we have everything we need", [
    `Thank you. We have everything we need for ${details.insured}, and an underwriter is now looking at it.`,
    "We'll write again once there's a decision.",
  ]);

export const draftReferred = (details: LetterDetails): Draft =>
  write(details, "with our senior team", [
    `${details.insured} needs a second look from one of our senior underwriters, so our answer may take a little longer.`,
    "You don't need to do anything. We'll write again once there's a decision.",
  ]);
