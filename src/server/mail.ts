export interface OutgoingEmail {
  /** The same for every attempt, so a real mail service can ignore a second copy. */
  id: string;
  to: string;
  subject: string;
  text: string;
  messageId: string;
  inReplyTo: string | null;
}

export interface Mailer {
  /** Throws when the email couldn't be sent. */
  deliver(email: OutgoingEmail): Promise<void>;
}

/** Sample brokers use example.com, which can never be real. Their emails are kept here and go nowhere. */
export const simulatedMailer: Mailer = {
  async deliver({ to }) {
    if (!/[@.]example\.com$/i.test(to)) throw new Error("Only sample brokers can be emailed.");
  },
};
