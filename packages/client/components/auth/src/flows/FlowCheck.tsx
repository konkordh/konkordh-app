import { Show, createSignal } from "solid-js";

import { Trans, useLingui } from "@lingui/solid/macro";
import { styled } from "styled-system/jsx";

import { A, useNavigate } from "@revolt/routing";
import { Button, Row, Symbol, Text, TextField } from "@revolt/ui";

import { FlowTitle } from "./Flow";
import { MailProvider } from "./MailProvider";
import { verifyTokenFrom } from "./verifyLink";

/**
 * Keep track of email within the same session
 */
let email = "postmaster@revolt.wtf";

/**
 * Persist email information temporarily
 */
export function setFlowCheckEmail(e: string) {
  email = e;
}

/**
 * Flow to tell the user to check their email
 */
export default function FlowCheck() {
  const navigate = useNavigate();
  const { t } = useLingui();
  const [wrong, setWrong] = createSignal(false);

  /**
   * Konkord: Stoat's email link opens Stoat's site; pasted here, the account
   * is confirmed on our site and signed in right away (no password again)
   */
  function confirmHere(event: SubmitEvent) {
    event.preventDefault();
    const link = new FormData(event.currentTarget as HTMLFormElement).get("link");
    const token = typeof link === "string" ? verifyTokenFrom(link) : undefined;
    setWrong(!token);
    if (token) navigate(`/login/verify/${token}`, { replace: true });
  }

  return (
    <>
      <FlowTitle
        subtitle={
          <Trans>
            We've sent you a verification email. Please allow up to 10 minutes
            for it to arrive.
          </Trans>
        }
      >
        <Trans>Check your email</Trans>
      </FlowTitle>
      <PasteLink onSubmit={confirmHere}>
        <Text class="label" size="small">
          <Trans>
            To sign in right away, copy the link in the email (right click,
            copy link) and paste it here. Clicking it opens Stoat's site: then
            come back and sign in with your email and password.
          </Trans>
        </Text>
        <TextField
          name="link"
          label={t`Link from the email`}
          placeholder="https://stoat.chat/…/login/verify/…"
          autocomplete="off"
          inputmode="url"
        />
        <Show when={wrong()}>
          <Text class="label" size="small">
            <Trans>That isn't the link from the confirmation email.</Trans>
          </Text>
        </Show>
        <Button type="submit">
          <Trans>Confirm and sign in</Trans>
        </Button>
      </PasteLink>
      {/* Konkord: accounts live on Stoat, so its name is on the e-mail */}
      <span style={{ opacity: "0.7", "font-size": "0.9em" }}>
        O e-mail chega com o nome do Stoat, que guarda as contas do Konkordh.
        Olhe também a caixa de spam.
      </span>
      <Row align justify>
        <A href="..">
          <Button variant="text">
            <Symbol size={18}>arrow_back</Symbol> <Trans>Back</Trans>
          </Button>
        </A>
        <Show when={email}>
          <MailProvider email={email} />
        </Show>
      </Row>
      {import.meta.env.DEV && (
        <div
          style={{
            position: "fixed",
            top: 0,
            left: 0,
            background: "white",
            color: "black",
            cursor: "pointer",
          }}
          onClick={() => {
            navigate("/login/verify/abc", { replace: true });
          }}
        >
          Mock Verify
        </div>
      )}
    </>
  );
}

const PasteLink = styled("form", {
  base: {
    display: "flex",
    flexDirection: "column",
    gap: "var(--gap-md)",
    margin: "var(--gap-md) 0",
  },
});
