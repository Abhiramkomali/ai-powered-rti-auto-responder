
"use client";

import { FormEvent, useState } from "react";

import { useResponseDraftBridge } from "./response-draft-bridge";
import styles from "./ai-assistant.module.css";

type Message = {
  role: "user" | "assistant";
  content: string;
};

type RequestOption = {
  id: string;
  referenceNumber: string;
  subject: string;
  status?: string;
};

const citizenPrompts = [
  "How do I submit an RTI request?",
  "What does Under Review mean?",
  "How can I track my application?",
];

const officerPrompts = [
  "Summarize the selected application.",
  "What information is being requested?",
  "What details may need verification?",
];

function requiresApplicationContext(message: string) {
  return (
    /\b(selected application|this application|application-specific)\b/i.test(
      message,
    ) ||
    /\b(summarize|summarise|summary)\b.{0,50}\b(application|request)\b/i.test(
      message,
    ) ||
    /\b(what information is being requested|details may need verification)\b/i.test(
      message,
    ) ||
    /\b(draft|prepare|generate|write|compose|create)\b.{0,60}\b(response|reply|answer)\b/i.test(
      message,
    )
  );
}

export function AiAssistant({
  audience,
  requests = [],
  providerConfigured,
  canTransferDraft = false,
  defaultOpen = false,
}: {
  audience: "citizen" | "officer";
  requests?: RequestOption[];
  providerConfigured: boolean;
  canTransferDraft?: boolean;
  defaultOpen?: boolean;
}) {
  const responseDraftBridge = useResponseDraftBridge();

  const [isOpen, setIsOpen] = useState(defaultOpen);
  const [messages, setMessages] = useState<Message[]>([]);
  const [draft, setDraft] = useState("");
  const [requestId, setRequestId] = useState("");
  const [error, setError] = useState("");
  const [retryMessage, setRetryMessage] = useState<string | null>(null);
  const [isSending, setIsSending] = useState(false);
  const [transferMessage, setTransferMessage] = useState("");

  const prompts =
    audience === "citizen" ? citizenPrompts : officerPrompts;

  const selectedRequest = requests.find(
    (request) => request.id === requestId,
  );

  function handleRequestChange(newRequestId: string) {
    setRequestId(newRequestId);
    setMessages([]);
    setDraft("");
    setError("");
    setRetryMessage(null);
    setTransferMessage("");
  }

  function clearChat() {
    setMessages([]);
    setDraft("");
    setError("");
    setRetryMessage(null);
    setTransferMessage("");
  }

  function handleUseAsResponseDraft(content: string) {
    if (
      audience !== "officer" ||
      !canTransferDraft ||
      !selectedRequest ||
      !responseDraftBridge
    ) {
      return;
    }

    responseDraftBridge.transferDraft(selectedRequest.id, content);

    setTransferMessage(
      `AI response sent to the Response Draft editor for ${selectedRequest.referenceNumber}. Review it before saving.`,
    );
  }

  async function sendMessage(content: string) {
    const text = content.trim();

    if (!text || isSending) return;

    if (
      audience === "officer" &&
      requests.length > 0 &&
      !requestId &&
      requiresApplicationContext(text)
    ) {
      setError(
        "Please select an RTI application from Application context before asking an application-specific question or requesting a response draft.",
      );
      return;
    }

    const nextMessages: Message[] = [
      ...messages,
      { role: "user", content: text },
    ];

    setMessages(nextMessages);
    setDraft("");
    setError("");
    setRetryMessage(text);
    setTransferMessage("");
    setIsSending(true);

    try {
      const response = await fetch("/api/assistant/chat", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          messages: nextMessages.slice(-10),
          ...(requestId ? { requestId } : {}),
        }),
      });

      const result = await response.json();

      if (!response.ok || typeof result.reply !== "string") {
        throw new Error(
          result.error ??
            "The assistant could not answer. Please retry.",
        );
      }

      setMessages((current) => [
        ...current,
        {
          role: "assistant",
          content: result.reply,
        },
      ]);

      setRetryMessage(null);
    } catch (sendError) {
      setError(
        sendError instanceof Error
          ? sendError.message
          : "The assistant could not answer. Please retry.",
      );

      setMessages((current) => current.slice(0, -1));
    } finally {
      setIsSending(false);
    }
  }

  function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    void sendMessage(draft);
  }

  return (
    <section
      className={styles.assistant}
      aria-label="Soochna AI Assistant"
    >
      <button
        className={styles.launcher}
        type="button"
        aria-expanded={isOpen}
        onClick={() => setIsOpen((open) => !open)}
      >
        <span className={styles.launcherMark} aria-hidden="true">
          S
        </span>

        <span>
          <strong>Soochna AI Assistant</strong>
          <small>
            {isOpen
              ? "Close assistant"
              : "Ask about RTI and this portal"}
          </small>
        </span>

        <span className={styles.launcherArrow} aria-hidden="true">
          {isOpen ? "−" : "+"}
        </span>
      </button>

      {isOpen && (
        <div className={styles.panel}>
          <header className={styles.header}>
            <div>
              <strong>Soochna AI Assistant</strong>

              <span className={styles.mode}>
                {providerConfigured
                  ? "AI providers configured"
                  : "Demonstration mode · no AI key"}
              </span>
            </div>

            <button
              className={styles.clearButton}
              type="button"
              onClick={clearChat}
              disabled={
                messages.length === 0 &&
                !error &&
                !draft &&
                !retryMessage
              }
            >
              Clear chat
            </button>
          </header>

          {requests.length > 0 && (
            <label className={styles.contextPicker}>
              <span>
                {audience === "citizen"
                  ? "Ask about your application (optional)"
                  : "Application context"}
              </span>

              <select
                value={requestId}
                onChange={(event) =>
                  handleRequestChange(event.target.value)
                }
                disabled={isSending}
              >
                <option value="">General question</option>

                {requests.map((request) => (
                  <option value={request.id} key={request.id}>
                    {request.referenceNumber} · {request.subject}
                  </option>
                ))}
              </select>

              <small>
                {selectedRequest
                  ? `Selected: ${selectedRequest.referenceNumber}. Application details will be included as AI context.`
                  : audience === "officer"
                    ? "Select an application before requesting its summary, analysis, or response draft. General questions do not include application details."
                    : "Select an application if you want help related to a specific request."}
              </small>
            </label>
          )}

          <div
            className={styles.transcript}
            aria-live="polite"
            aria-relevant="additions text"
          >
            {messages.length === 0 ? (
              <div className={styles.emptyState}>
                <span
                  className={styles.emptyIcon}
                  aria-hidden="true"
                >
                  ?
                </span>

                <strong>How can I help?</strong>

                <p>
                  {audience === "citizen"
                    ? "Ask about submitting, tracking, or understanding your RTI request."
                    : "Ask about an authorized application or the officer workflow."}
                </p>

                <div className={styles.suggestions}>
                  {prompts.map((prompt) => (
                    <button
                      key={prompt}
                      type="button"
                      onClick={() => void sendMessage(prompt)}
                      disabled={isSending}
                    >
                      {prompt}
                    </button>
                  ))}
                </div>
              </div>
            ) : (
              messages.map((message, index) => (
                <article
                  className={`${styles.message} ${
                    message.role === "user"
                      ? styles.userMessage
                      : styles.assistantMessage
                  }`}
                  key={`${index}-${message.role}`}
                >
                  <span>
                    {message.role === "user"
                      ? "You"
                      : "Soochna Assistant"}
                  </span>

                  <p>{message.content}</p>

                  {message.role === "assistant" &&
                    audience === "officer" &&
                    canTransferDraft &&
                    selectedRequest &&
                    selectedRequest.status !== "RESPONSE_ISSUED" &&
                    responseDraftBridge && (
                      <button
                        type="button"
                        className={styles.clearButton}
                        onClick={() =>
                          handleUseAsResponseDraft(message.content)
                        }
                      >
                        Use as Response Draft
                      </button>
                    )}
                </article>
              ))
            )}

            {isSending && (
              <div
                className={`${styles.message} ${styles.assistantMessage}`}
                role="status"
                aria-label="Assistant is responding"
              >
                <span>Soochna Assistant</span>

                <p className={styles.typing}>
                  <i />
                  <i />
                  <i />
                </p>
              </div>
            )}
          </div>

          {transferMessage && (
            <div className={styles.mode} role="status">
              {transferMessage}
            </div>
          )}

          {error && (
            <div className={styles.error} role="alert">
              <span>{error}</span>

              {retryMessage && (
                <button
                  type="button"
                  onClick={() => void sendMessage(retryMessage)}
                  disabled={isSending}
                >
                  Retry
                </button>
              )}
            </div>
          )}

          <form
            className={styles.composer}
            onSubmit={handleSubmit}
          >
            <label
              className={styles.visuallyHidden}
              htmlFor="soochna-assistant-message"
            >
              Your message
            </label>

            <textarea
              id="soochna-assistant-message"
              rows={2}
              maxLength={4000}
              placeholder="Type a question..."
              value={draft}
              onChange={(event) => setDraft(event.target.value)}
              disabled={isSending}
            />

            <button
              type="submit"
              disabled={isSending || !draft.trim()}
              aria-label="Send message"
            >
              Send
            </button>
          </form>

          <p className={styles.disclaimer}>
            {providerConfigured
              ? "AI can make mistakes. Do not enter sensitive personal details. Verify all information with an authorized human officer."
              : "Demo answers are limited and not generated by AI. This prototype is not an official government service."}
          </p>
        </div>
      )}
    </section>
  );
}
