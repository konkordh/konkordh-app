import { Trans, useLingui } from "@lingui/solid/macro";
import { Show } from "solid-js";
import { styled } from "styled-system/jsx";

import { useSound } from "@revolt/client";
import { useState } from "@revolt/state";
import {
  CategoryButton,
  Checkbox,
  Column,
  IconButton,
  Slider,
  Symbol,
  Text,
} from "@revolt/ui";

export default function Sounds() {
  const { settings, sounds, voice } = useState();
  const soundController = useSound();
  const { t } = useLingui();

  const playSoundString = t`Play sound`;

  return (
    <Show when={settings.desktopNotificationsState !== "unsupported"}>
      <Column>
        <Text class="title">
          <Trans>Sounds</Trans>
        </Text>
        {/* Konkord: one volume for every sound, played when let go to try it */}
        <Text class="label">Volume dos sons</Text>
        <Slider
          min={0}
          max={1}
          step={0.05}
          value={voice.soundVolume}
          onInput={(event) => (voice.soundVolume = event.currentTarget.value)}
          onChange={() => soundController.playSound("userJoinVoice", true)}
          labelFormatter={(value) => `${Math.round(value * 100)}%`}
        />
        <CategoryButton.Group>
          <CategoryButton
            action={<Checkbox checked={sounds.enabled("message")} />}
            onClick={() => sounds.toggle("message")}
            icon="blank"
          >
            <Content>
              <Trans>Message Received</Trans>{" "}
              <IconButton
                onPress={() => soundController.playSound("message", true)}
                use:floating={{
                  tooltip: {
                    placement: "top",
                    content: playSoundString,
                  },
                }}
              >
                <Symbol
                  color={"var(--md-sys-color-on-secondary-container)"}
                  size={18}
                >
                  volume_up
                </Symbol>
              </IconButton>
            </Content>
          </CategoryButton>
          <CategoryButton
            action={<Checkbox checked={sounds.enabled("mute")} />}
            onClick={() => sounds.toggle("mute")}
            icon="blank"
          >
            <Content>
              <Trans>Mute</Trans>
              <IconButton
                onPress={() => soundController.playSound("mute", true)}
                use:floating={{
                  tooltip: {
                    placement: "top",
                    content: playSoundString,
                  },
                }}
              >
                <Symbol
                  color={"var(--md-sys-color-on-secondary-container)"}
                  size={18}
                >
                  volume_up
                </Symbol>
              </IconButton>
            </Content>
          </CategoryButton>
          <CategoryButton
            action={<Checkbox checked={sounds.enabled("unmute")} />}
            onClick={() => sounds.toggle("unmute")}
            icon="blank"
          >
            <Content>
              <Trans>Unmute</Trans>
              <IconButton
                onPress={() => soundController.playSound("unmute", true)}
                use:floating={{
                  tooltip: {
                    placement: "top",
                    content: playSoundString,
                  },
                }}
              >
                <Symbol
                  color={"var(--md-sys-color-on-secondary-container)"}
                  size={18}
                >
                  volume_up
                </Symbol>
              </IconButton>
            </Content>
          </CategoryButton>
          <CategoryButton
            action={<Checkbox checked={sounds.enabled("deafen")} />}
            onClick={() => sounds.toggle("deafen")}
            icon="blank"
          >
            <Content>
              <Trans>Deafen</Trans>
              <IconButton
                onPress={() => soundController.playSound("deafen", true)}
                use:floating={{
                  tooltip: {
                    placement: "top",
                    content: playSoundString,
                  },
                }}
              >
                <Symbol
                  color={"var(--md-sys-color-on-secondary-container)"}
                  size={18}
                >
                  volume_up
                </Symbol>
              </IconButton>
            </Content>
          </CategoryButton>
          <CategoryButton
            action={<Checkbox checked={sounds.enabled("undeafen")} />}
            onClick={() => sounds.toggle("undeafen")}
            icon="blank"
          >
            <Content>
              <Trans>Undeafen</Trans>
              <IconButton
                onPress={() => soundController.playSound("undeafen", true)}
                use:floating={{
                  tooltip: {
                    placement: "top",
                    content: playSoundString,
                  },
                }}
              >
                <Symbol
                  color={"var(--md-sys-color-on-secondary-container)"}
                  size={18}
                >
                  volume_up
                </Symbol>
              </IconButton>
            </Content>
          </CategoryButton>
          {/* I don't think we need this? */}
          <Show when={false}>
            <CategoryButton
              action={<Checkbox onChange={(value) => void value} />}
              onClick={() => void 0}
              icon="blank"
            >
              <Trans>Message Sent</Trans>
            </CategoryButton>
          </Show>
          {/* Konkord: calls in DMs and group conversations */}
          <CategoryButton
            action={<Checkbox checked={sounds.enabled("ringtoneIncoming")} />}
            onClick={() => sounds.toggle("ringtoneIncoming")}
            icon="blank"
          >
            <Content>
              <Trans>Someone calls you</Trans>
              <IconButton
                onPress={() => soundController.playRing("in")}
                use:floating={{
                  tooltip: {
                    placement: "top",
                    content: playSoundString,
                  },
                }}
              >
                <Symbol
                  color={"var(--md-sys-color-on-secondary-container)"}
                  size={18}
                >
                  volume_up
                </Symbol>
              </IconButton>
            </Content>
          </CategoryButton>
          {/* Konkord: calls in DMs and group conversations */}
          <CategoryButton
            action={<Checkbox checked={sounds.enabled("ringtoneOutgoing")} />}
            onClick={() => sounds.toggle("ringtoneOutgoing")}
            icon="blank"
          >
            <Content>
              <Trans>Calling someone</Trans>
              <IconButton
                onPress={() => soundController.playRing("out")}
                use:floating={{
                  tooltip: {
                    placement: "top",
                    content: playSoundString,
                  },
                }}
              >
                <Symbol
                  color={"var(--md-sys-color-on-secondary-container)"}
                  size={18}
                >
                  volume_up
                </Symbol>
              </IconButton>
            </Content>
          </CategoryButton>
          <CategoryButton
            action={<Checkbox checked={sounds.enabled("userJoinVoice")} />}
            onClick={() => sounds.toggle("userJoinVoice")}
            icon="blank"
          >
            <Content>
              <Trans>User Joined Call</Trans>
              <IconButton
                onPress={() => soundController.playSound("userJoinVoice", true)}
                use:floating={{
                  tooltip: {
                    placement: "top",
                    content: playSoundString,
                  },
                }}
              >
                <Symbol
                  color={"var(--md-sys-color-on-secondary-container)"}
                  size={18}
                >
                  volume_up
                </Symbol>
              </IconButton>
            </Content>
          </CategoryButton>
          <CategoryButton
            action={<Checkbox checked={sounds.enabled("userLeaveVoice")} />}
            onClick={() => sounds.toggle("userLeaveVoice")}
            icon="blank"
          >
            <Content>
              <Trans>User Left Call</Trans>
              <IconButton
                onPress={() =>
                  soundController.playSound("userLeaveVoice", true)
                }
                use:floating={{
                  tooltip: {
                    placement: "top",
                    content: playSoundString,
                  },
                }}
              >
                <Symbol
                  color={"var(--md-sys-color-on-secondary-container)"}
                  size={18}
                >
                  volume_up
                </Symbol>
              </IconButton>
            </Content>
          </CategoryButton>
          <CategoryButton
            action={<Checkbox checked={sounds.enabled("streamStart")} />}
            onClick={() => sounds.toggle("streamStart")}
            icon="blank"
          >
            <Content>
              <Trans>Stream Start</Trans>
              <IconButton
                onPress={() => soundController.playSound("streamStart", true)}
                use:floating={{
                  tooltip: {
                    placement: "top",
                    content: playSoundString,
                  },
                }}
              >
                <Symbol
                  color={"var(--md-sys-color-on-secondary-container)"}
                  size={18}
                >
                  volume_up
                </Symbol>
              </IconButton>
            </Content>
          </CategoryButton>
          <CategoryButton
            action={<Checkbox checked={sounds.enabled("streamEnd")} />}
            onClick={() => sounds.toggle("streamEnd")}
            icon="blank"
          >
            <Content>
              <Trans>Stream End</Trans>
              <IconButton
                onPress={() => soundController.playSound("streamEnd", true)}
                use:floating={{
                  tooltip: {
                    placement: "top",
                    content: playSoundString,
                  },
                }}
              >
                <Symbol
                  color={"var(--md-sys-color-on-secondary-container)"}
                  size={18}
                >
                  volume_up
                </Symbol>
              </IconButton>
            </Content>
          </CategoryButton>
        </CategoryButton.Group>
      </Column>
    </Show>
  );
}

/**
 * Sound content wrapper
 */
const Content = styled("div", {
  base: {
    display: "flex",
    flexGrow: 1,
    flexDirection: "row",
    alignItems: "center",
  },
});
