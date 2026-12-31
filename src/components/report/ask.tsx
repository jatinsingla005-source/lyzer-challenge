import { draftQuestion } from "@/domain/letters";
import { type AskedQuestion, suggestedQuestions } from "@/domain/questions";
import type { FullView } from "@/domain/views";
import { ReasonAction } from "../file/forms";
import { LetterForm } from "../file/letter";
import { RefreshWhilePreparing } from "../file/live";
import { More, Section } from "../file/parts";
import { Button } from "../ui/button";
import { SidePanel } from "../ui/dialog";
import { AskBox } from "./ask-box";
import { Said } from "./rows";

const ASK_BROKER = "Ask the broker this";

/** The way each person already has of asking the broker, with the question filled in. */
function AskBroker({ file, question, signedBy }: { file: FullView; question: string; signedBy: string }) {
  if (file.actions.includes("ask_for_more")) {
    return (
      <div className="-ml-4">
        <ReasonAction
          file={file}
          action="ask_for_more"
          field="questions"
          label={ASK_BROKER}
          title="Ask for more information"
          description="The report goes back to the assistant, who writes to the broker."
          reasonLabel="What do you need to know?"
          submit="Send back"
          variant="quiet"
          initial={question}
        />
      </div>
    );
  }
  if (!file.actions.includes("send_email")) return null;
  return (
    <More title={ASK_BROKER}>
      <LetterForm
        file={file}
        action="send_email"
        input={{ kind: "query" }}
        draft={draftQuestion(question, { contact: file.brokerContact, insured: file.insuredName, signedBy })}
        to={file.brokerEmail}
        confirmSender={file.confirmSender}
        primary={false}
      />
    </More>
  );
}

function Answer({ file, asked: { text, status, problem, answer }, signedBy }: { file: FullView; asked: AskedQuestion; signedBy: string }) {
  return (
    <div className="grid gap-1 text-sm">
      <p className="font-medium wrap-anywhere">{text}</p>
      {status === "waiting" && <p>Looking in the papers.</p>}
      {problem && <p className="text-bad">{problem}</p>}
      {answer && (answer.found ? <Said file={file} statement={answer} /> : <p>{answer.text}</p>)}
      {answer?.brokerMayKnow && <AskBroker file={file} question={text} signedBy={signedBy} />}
    </div>
  );
}

function Questions({ file, signedBy }: { file: FullView; signedBy: string }) {
  const { questions, whyNoAsk } = file;
  const last = questions.at(-1);
  const earlier = questions.slice(0, -1).reverse();
  const waiting = last?.status === "waiting";
  const answered = new Set(questions.filter(({ status }) => status !== "failed").map(({ text }) => text));
  return (
    <>
      {waiting && <RefreshWhilePreparing />}
      {whyNoAsk ? (
        <p className="text-sm">{whyNoAsk}</p>
      ) : (
        <AskBox file={{ id: file.id, version: file.version }} waiting={waiting} suggested={suggestedQuestions(file).filter((question) => !answered.has(question))} />
      )}
      <div aria-live="polite">{last && <Answer key={last.id} file={file} asked={last} signedBy={signedBy} />}</div>
      {earlier.length > 0 && (
        <More title="Earlier questions">
          {earlier.map((each) => (
            <Answer key={each.id} file={file} asked={each} signedBy={signedBy} />
          ))}
        </More>
      )}
    </>
  );
}

const TITLE = "Ask about this report";

/** Questions about this report, answered only from its own papers. */
export const AskAboutReport = ({ file, signedBy }: { file: FullView; signedBy: string }) =>
  file.actions.includes("ask") ? (
    <Section title={TITLE} id="ask">
      <Questions file={file} signedBy={signedBy} />
    </Section>
  ) : null;

/** The same questions behind one button, for someone whose main job on this page is another. */
export const AskButton = ({ file, signedBy }: { file: FullView; signedBy: string }) =>
  file.actions.includes("ask") ? (
    <SidePanel title={TITLE} description="Answers come only from this case's papers." trigger={<Button variant="secondary">Ask a question</Button>}>
      <div className="grid gap-3">
        <Questions file={file} signedBy={signedBy} />
      </div>
    </SidePanel>
  ) : null;
