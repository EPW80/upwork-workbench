import { useMemo } from "react";
import { pickString } from "@/lib/json";
import { itemId, itemRows } from "@/components/shared/records";
import { RawDataDetails } from "@/components/shared/RawDataDetails";

type MessagesViewProps = {
  busy: boolean;
  roomId: string;
  messageText: string;
  messageReviewed: boolean;
  roomMessages: unknown;
  workItems: unknown;
  onRoomIdChange: (value: string) => void;
  onMessageChange: (value: string) => void;
  onMessageReviewedChange: (checked: boolean) => void;
  onSend: () => void;
  onLoadMessages: (roomId: string) => void;
  onMissingRoomId: () => void;
};

export function MessagesView({
  busy,
  roomId,
  messageText,
  messageReviewed,
  roomMessages,
  workItems,
  onRoomIdChange,
  onMessageChange,
  onMessageReviewedChange,
  onSend,
  onLoadMessages,
  onMissingRoomId,
}: MessagesViewProps) {
  const messages = useMemo(
    () => itemRows(roomMessages),
    [roomMessages],
  );

  return (
    <>
      <h2>Messages</h2>
      <p className="help">
        A freelancer can reply only in a room the client already opened.
      </p>
      <label className="field">
        Room id
        <input
          value={roomId}
          disabled={busy}
          onChange={(event) => onRoomIdChange(event.target.value)}
          onKeyDown={(event) => {
            if (event.key === "Enter" && roomId.trim() && !busy) {
              event.preventDefault();
              onLoadMessages(roomId.trim());
            }
          }}
        />
      </label>
      <label className="field">
        Message
        <textarea
          value={messageText}
          disabled={busy}
          onChange={(event) => onMessageChange(event.target.value)}
        />
      </label>
      <label className="check">
        <input
          type="checkbox"
          checked={messageReviewed}
          disabled={busy || !roomId.trim() || !messageText.trim()}
          onChange={(event) => onMessageReviewedChange(event.target.checked)}
        />
        I reviewed this message and want to send it.
      </label>
      <div className="row">
        <button
          className="solid"
          disabled={
            busy ||
            !messageReviewed ||
            !roomId.trim() ||
            !messageText.trim()
          }
          onClick={onSend}
        >
          Send message
        </button>
        <button
          className="ghost"
          disabled={busy || !roomId.trim()}
          onClick={() => {
            if (roomId.trim()) onLoadMessages(roomId.trim());
            else onMissingRoomId();
          }}
        >
          Load room messages
        </button>
      </div>
      {roomMessages ? (
        <>
          <h3>Room messages</h3>
          {messages.length === 0 ? (
            <p className="help">No room messages yet.</p>
          ) : (
            messages.map((message) => {
              const sender = pickString(message, [
                "sender",
                "sender_name",
                "from",
                "author",
                "username",
              ]);
              const timestamp = pickString(message, [
                "timestamp",
                "created_at",
                "date",
                "time",
              ]);
              const content = pickString(message, [
                "text",
                "message",
                "content",
                "body",
              ]);
              return (
                <div className="stack" key={itemId(message) || (content ?? "")}>
                  {sender || timestamp ? (
                    <p className="help">
                      {sender ?? ""}
                      {sender && timestamp ? " · " : ""}
                      {timestamp ?? ""}
                    </p>
                  ) : null}
                  {content ? <p>{content}</p> : null}
                </div>
              );
            })
          )}
        </>
      ) : null}
      {roomMessages != null && <RawDataDetails payload={roomMessages} summary="Raw message data" />}
      <RawDataDetails payload={workItems} />
    </>
  );
}
