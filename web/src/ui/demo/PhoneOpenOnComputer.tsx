import { useState } from "preact/hooks";
import {
  buildPhoneSharePayload,
  copyText,
  PHONE_HELPER_TEXTS,
  type PhoneSharePayload,
  type ShareOutcome,
  shareOrCopy,
} from "../../demo/phoneHelper.ts";
import { demoStyles as s } from "./demoStyles.ts";
import { demoTexts } from "./demoTexts.ts";

export interface PhoneOpenOnComputerProps {
  shareUrl: string;
  onShare?: (payload: PhoneSharePayload) => void | Promise<void>;
  onWatchDemo?: () => void;
  onMakeOwn?: () => void;
  onBack?: () => void;
}

export type PhoneFeedback = "idle" | ShareOutcome;

export interface PhoneOpenOnComputerViewProps extends PhoneOpenOnComputerProps {
  feedback: PhoneFeedback;
  onShareClick: () => void;
  onCopyClick: () => void;
}

export function PhoneOpenOnComputerView({
  shareUrl,
  onWatchDemo,
  onMakeOwn,
  onBack,
  feedback,
  onShareClick,
  onCopyClick,
}: PhoneOpenOnComputerViewProps) {
  const shownUrl = shareUrl.trim();
  return (
    <section class="demo-phone" style={s.section}>
      <h2 class="demo-title" style={s.title}>
        {demoTexts.phone.title}
      </h2>
      <p class="demo-lead" style={s.lead}>
        {demoTexts.phone.lead}
      </p>
      {shownUrl !== "" && (
        <p class="demo-url" style={s.url}>
          {shownUrl}
        </p>
      )}
      <div class="demo-actions" style={s.actions}>
        <button
          type="button"
          class="demo-button demo-button-primary"
          style={s.primary}
          onClick={onShareClick}
        >
          {demoTexts.phone.share}
        </button>
        <button
          type="button"
          class="demo-button demo-button-ghost"
          style={s.ghost}
          onClick={onCopyClick}
        >
          {demoTexts.phone.copy}
        </button>
        {onWatchDemo && (
          <button
            type="button"
            class="demo-button demo-button-secondary"
            style={s.secondary}
            onClick={onWatchDemo}
          >
            {demoTexts.landing.watchDemo}
          </button>
        )}
      </div>
      {feedback === "copied" && (
        <p class="demo-feedback" role="status" style={s.feedback}>
          {demoTexts.phone.copied}
        </p>
      )}
      {feedback === "shared" && (
        <p class="demo-feedback" role="status" style={s.feedback}>
          {demoTexts.phone.shared}
        </p>
      )}
      {feedback === "failed" && (
        <p class="demo-feedback demo-error" role="alert" style={s.error}>
          {demoTexts.phone.failed}
        </p>
      )}
      <div class="demo-hint" style={s.hintBox}>
        <h3 class="demo-hint-title" style={s.hintTitle}>
          {demoTexts.phone.savedMessagesTitle}
        </h3>
        <p class="demo-hint-body" style={s.hintBody}>
          {PHONE_HELPER_TEXTS.savedMessagesHint}
        </p>
      </div>
      {(onMakeOwn || onBack) && (
        <div class="demo-actions" style={s.actions}>
          {onMakeOwn && (
            <button
              type="button"
              class="demo-button demo-button-secondary"
              style={s.secondary}
              onClick={onMakeOwn}
            >
              {demoTexts.phone.makeOwn}
            </button>
          )}
          {onBack && (
            <button
              type="button"
              class="demo-button demo-button-ghost"
              style={s.ghost}
              onClick={onBack}
            >
              {demoTexts.phone.back}
            </button>
          )}
        </div>
      )}
    </section>
  );
}

export function PhoneOpenOnComputer({
  shareUrl,
  onShare,
  onWatchDemo,
  onMakeOwn,
  onBack,
}: PhoneOpenOnComputerProps) {
  const [feedback, setFeedback] = useState<PhoneFeedback>("idle");
  const payload = buildPhoneSharePayload(shareUrl);

  async function handleShare() {
    if (onShare) {
      try {
        await onShare(payload);
        setFeedback("shared");
      } catch {
        setFeedback("failed");
      }
      return;
    }
    setFeedback(await shareOrCopy(payload.url));
  }

  async function handleCopy() {
    setFeedback((await copyText(payload.url)) ? "copied" : "failed");
  }

  return (
    <PhoneOpenOnComputerView
      shareUrl={shareUrl}
      feedback={feedback}
      onShareClick={() => {
        void handleShare();
      }}
      onCopyClick={() => {
        void handleCopy();
      }}
      {...(onWatchDemo === undefined ? {} : { onWatchDemo })}
      {...(onMakeOwn === undefined ? {} : { onMakeOwn })}
      {...(onBack === undefined ? {} : { onBack })}
    />
  );
}
