import { createFormControl, createFormGroup } from "solid-forms";
import { For, Show, createEffect, on } from "solid-js";

import { Trans, useLingui } from "@lingui/solid/macro";
import type { API } from "@stoat/lib";

import { useClient } from "@revolt/client";
import { useInstance } from "@revolt/instance";
import { useModals } from "@revolt/modal";
import {
  Button,
  CircularProgress,
  Column,
  Form2,
  MenuItem,
  Row,
  Text,
} from "@revolt/ui";

import { cropProcess } from "@revolt/modal/modals/CropProcess";
import { EditCurrentPicture } from "@revolt/modal/modals/decorate/EditCurrent";
import {
  keepOriginal,
  originalKey,
} from "@revolt/modal/modals/decorate/pictures";

import { ServerSettingsProps } from "../ServerSettings";
import { saveBar, saveNote } from "../user/profile/UserProfileEditor";

/**
 * Server overview
 */
export default function ServerOverview(props: ServerSettingsProps) {
  const { t } = useLingui();
  const client = useClient();
  const { showError } = useModals();
  const instance = useInstance();

  /* eslint-disable solid/reactivity */
  const editGroup = createFormGroup({
    name: createFormControl(props.server.name),
    description: createFormControl(props.server.description || ""),
    icon: createFormControl<string | File[] | null>(
      props.server.animatedIconURL,
    ),
    banner: createFormControl<string | File[] | null>(props.server.bannerURL),
    sys_user_joined: createFormControl(
      props.server.systemMessages?.user_joined ?? "none",
    ),
    sys_user_left: createFormControl(
      props.server.systemMessages?.user_left ?? "none",
    ),
    sys_user_kicked: createFormControl(
      props.server.systemMessages?.user_kicked ?? "none",
    ),
    sys_user_banned: createFormControl(
      props.server.systemMessages?.user_banned ?? "none",
    ),
  });

  const channels = () =>
    props.server.channels.map((channel) => ({
      item: channel,
      value: channel.id,
    }));
  /* eslint-enable solid/reactivity */

  // Konkord: channel suggested for welcome / goodbye messages
  // (first text channel, preferring one without voice)
  const welcomeChannel = () => {
    const text = props.server.channels.filter(
      (channel) => channel.type === "TextChannel",
    );

    return text.find((channel) => !channel.isVoice) ?? text[0];
  };

  // Konkord: only offer the shortcut while both are disabled
  const showWelcomeShortcut = () =>
    editGroup.controls.sys_user_joined.value === "none" &&
    editGroup.controls.sys_user_left.value === "none";

  /**
   * Konkord: turn on welcome and goodbye messages in a channel (still needs Save)
   * @param channelId Channel id
   */
  function enableWelcome(channelId: string) {
    editGroup.controls.sys_user_joined.setValue(channelId);
    editGroup.controls.sys_user_joined.markDirty(true);
    editGroup.controls.sys_user_left.setValue(channelId);
    editGroup.controls.sys_user_left.markDirty(true);
  }

  // update fields (if they are not dirty) ourselves:
  createEffect(
    on(
      () => props.server.name,
      (name) =>
        !editGroup.controls.name.isDirty &&
        editGroup.controls.name.setValue(name),
      { defer: true },
    ),
  );

  createEffect(
    on(
      () => props.server.description,
      (description) =>
        description &&
        !editGroup.controls.description.isDirty &&
        editGroup.controls.description.setValue(description),
      { defer: true },
    ),
  );

  createEffect(
    on(
      () => props.server.animatedIconURL,
      (icon) =>
        !editGroup.controls.icon.isDirty &&
        editGroup.controls.icon.setValue(icon ?? null),
      { defer: true },
    ),
  );

  createEffect(
    on(
      () => props.server.bannerURL,
      (banner) =>
        !editGroup.controls.banner.isDirty &&
        editGroup.controls.banner.setValue(banner ?? null),
      { defer: true },
    ),
  );

  function onReset() {
    editGroup.controls.name.setValue(props.server.name);
    editGroup.controls.description.setValue(props.server.description || "");
    editGroup.controls.icon.setValue(props.server.animatedIconURL ?? null);
    editGroup.controls.banner.setValue(props.server.bannerURL ?? null);
    editGroup.controls.sys_user_joined.setValue(
      props.server.systemMessages?.user_joined ?? "none",
    );
    editGroup.controls.sys_user_left.setValue(
      props.server.systemMessages?.user_left ?? "none",
    );
    editGroup.controls.sys_user_kicked.setValue(
      props.server.systemMessages?.user_kicked ?? "none",
    );
    editGroup.controls.sys_user_banned.setValue(
      props.server.systemMessages?.user_banned ?? "none",
    );
  }

  async function onSubmit() {
    // Konkord: the uploaded picture, to keep its original once saved
    let uploadedPicture: { picked: File; id: string } | undefined;
    const changes: API.DataEditServer = {
      remove: [],
      system_messages: {
        // empty object => remove every system_message channel
        ...(props.server.systemMessages ?? {}),
      },
    };

    if (editGroup.controls.name.isDirty) {
      changes.name = editGroup.controls.name.value.trim();
    }

    if (editGroup.controls.description.isDirty) {
      const description = editGroup.controls.description.value.trim();

      if (description) {
        changes.description = description;
      } else {
        changes.remove!.push("Description");
      }
    }

    if (editGroup.controls.icon.isDirty) {
      if (!editGroup.controls.icon.value) {
        changes.remove!.push("Icon");
      } else if (Array.isArray(editGroup.controls.icon.value)) {
        const picked = editGroup.controls.icon.value[0];
        changes.icon = await client().uploadFile(
          "icons",
          picked,
          instance.mediaUrl,
        );
        uploadedPicture = { picked, id: changes.icon };
      }
    }

    if (editGroup.controls.banner.isDirty) {
      if (!editGroup.controls.banner.value) {
        changes.remove!.push("Banner");
      } else if (Array.isArray(editGroup.controls.banner.value)) {
        changes.banner = await client().uploadFile(
          "banners",
          editGroup.controls.banner.value[0],
          instance.mediaUrl,
        );
      }
    }

    if (editGroup.controls.sys_user_joined.isDirty) {
      if (
        editGroup.controls.sys_user_joined.value == "none" &&
        changes.system_messages?.user_joined
      ) {
        delete changes.system_messages.user_joined;
      } else {
        changes.system_messages!.user_joined =
          editGroup.controls.sys_user_joined.value;
      }
    }

    if (editGroup.controls.sys_user_left.isDirty) {
      if (
        editGroup.controls.sys_user_left.value == "none" &&
        changes.system_messages?.user_left
      ) {
        delete changes.system_messages.user_left;
      } else {
        changes.system_messages!.user_left =
          editGroup.controls.sys_user_left.value;
      }
    }

    if (editGroup.controls.sys_user_kicked.isDirty) {
      if (
        editGroup.controls.sys_user_kicked.value == "none" &&
        changes.system_messages?.user_kicked
      ) {
        delete changes.system_messages.user_kicked;
      } else {
        changes.system_messages!.user_kicked =
          editGroup.controls.sys_user_kicked.value;
      }
    }

    if (editGroup.controls.sys_user_banned.isDirty) {
      if (
        editGroup.controls.sys_user_banned.value == "none" &&
        changes.system_messages?.user_banned
      ) {
        delete changes.system_messages.user_banned;
      } else {
        changes.system_messages!.user_banned =
          editGroup.controls.sys_user_banned.value;
      }
    }

    // Konkord: Stoat's "too fast" is waited out for every request
    // (common/lib/stoatPatience.ts)
    await props.server.edit(changes);

    // Konkord: keep the icon under its frame (only now that the change
    // is saved), to change the frame later
    if (uploadedPicture)
      keepOriginal(
        originalKey(props.server.id, "icon"),
        uploadedPicture.picked,
        uploadedPicture.id,
      ).catch(() => {});
  }

  const save = Form2.useSubmitHandler(editGroup, onSubmit, onReset);
  // Konkord: a failed save left the button greyed out and no message
  const submit = async (event: Event) => {
    const saved = await save(event);
    if (!saved && editGroup.errors?.error) {
      showError(editGroup.errors.error);
      editGroup.setErrors(null);
    }
    return saved;
  };

  return (
    <Column gap="xl">
      <form onSubmit={submit}>
        <Column>
          <Form2.FileInput
            control={editGroup.controls.icon}
            accept="image/*"
            label={t`Server Icon`}
            imageJustify={false}
            maxSize={instance.limits().file_upload_size_limits["icons"]}
            process={cropProcess({
              ratio: 1,
              ratioLabel: t`Square`,
              circularMask: true,
              allowModeToggle: false,
              dialogTitle: t`Crop Server Icon`,
            })}
          />
          {/* Konkord: change the frame of the current icon */}
          <Show when={editGroup.controls.icon.value}>
            <Row>
              <EditCurrentPicture
                storeKey={originalKey(props.server.id, "icon")}
                uploaded={props.server.icon}
                pending={
                  Array.isArray(editGroup.controls.icon.value)
                    ? editGroup.controls.icon.value[0]
                    : undefined
                }
                maxSize={instance.limits().file_upload_size_limits["icons"]}
                dialogTitle={t`Edit current icon`}
                onDone={(file) => {
                  editGroup.controls.icon.setValue([file]);
                  editGroup.controls.icon.markDirty(true);
                }}
              >
                <Trans>Edit current icon</Trans>
              </EditCurrentPicture>
            </Row>
          </Show>
          <Form2.FileInput
            control={editGroup.controls.banner}
            accept="image/*"
            label={t`Server Banner`}
            imageAspect="232/100"
            imageRounded={false}
            imageJustify={false}
            maxSize={instance.limits().file_upload_size_limits["banners"]}
            process={cropProcess({
              ratio: 232 / 100,
              ratioLabel: t`Banner`,
              allowModeToggle: false,
              dialogTitle: t`Crop Server Banner`,
            })}
          />
          <Form2.TextField
            minlength={1}
            maxlength={32}
            counter
            name="name"
            control={editGroup.controls.name}
            label={t`Server Name`}
          />
          <Form2.TextField
            autosize
            min-rows={2}
            maxlength={1024}
            counter
            name="description"
            control={editGroup.controls.description}
            label={t`Server Description`}
            placeholder={t`This server is about...`}
          />
          <Text class="title" size="small">
            <Trans>System message channels</Trans>
          </Text>
          {/* Konkord: explain welcome / goodbye + one-click enable */}
          <Text>
            <Trans>
              Pick a channel to greet new members with a welcome message and to
              say goodbye when someone leaves. Disabled by default.
            </Trans>
          </Text>
          <Show when={showWelcomeShortcut() && welcomeChannel()}>
            {(channel) => (
              <div>
                <Button
                  variant="tonal"
                  onPress={() => enableWelcome(channel().id)}
                >
                  <Trans>
                    Use #{channel().name} for welcome and goodbye messages
                  </Trans>
                </Button>
              </div>
            )}
          </Show>
          <Column>
            <Form2.Select
              label={t`Welcome messages (member joined)`}
              control={editGroup.controls.sys_user_joined}
            >
              <MenuItem value="none">
                <Trans>Disabled</Trans>
              </MenuItem>
              <For each={channels()}>
                {(element) => (
                  <MenuItem value={element.value}>{element.item.name}</MenuItem>
                )}
              </For>
            </Form2.Select>
          </Column>
          <Column>
            <Form2.Select
              label={t`Goodbye messages (member left)`}
              control={editGroup.controls.sys_user_left}
            >
              <MenuItem value="none">
                <Trans>Disabled</Trans>
              </MenuItem>
              <For each={channels()}>
                {(element) => (
                  <MenuItem value={element.value}>{element.item.name}</MenuItem>
                )}
              </For>
            </Form2.Select>
          </Column>
          <Column>
            <Form2.Select
              label={t`User Kicked`}
              control={editGroup.controls.sys_user_kicked}
            >
              <MenuItem value="none">
                <Trans>Disabled</Trans>
              </MenuItem>
              <For each={channels()}>
                {(element) => (
                  <MenuItem value={element.value}>{element.item.name}</MenuItem>
                )}
              </For>
            </Form2.Select>
          </Column>
          <Column>
            <Form2.Select
              label={t`User Banned`}
              control={editGroup.controls.sys_user_banned}
            >
              <MenuItem value="none">
                <Trans>Disabled</Trans>
              </MenuItem>
              <For each={channels()}>
                {(element) => (
                  <MenuItem value={element.value}>{element.item.name}</MenuItem>
                )}
              </For>
            </Form2.Select>
          </Column>
          {/* Konkord: in sight while something is unsaved, like the profile's */}
          <div
            class={saveBar}
            data-unsaved={editGroup.isDirty ? "" : undefined}
          >
            <Show when={editGroup.isDirty}>
              <span class={saveNote}>
                {editGroup.isPending ? "Salvando…" : "Ainda não salvo"}
              </span>
            </Show>
            <Form2.Reset group={editGroup} onReset={onReset} />
            <Form2.Submit group={editGroup} requireDirty>
              <Trans>Save</Trans>
            </Form2.Submit>
            <Show when={editGroup.isPending}>
              <CircularProgress />
            </Show>
          </div>
        </Column>
      </form>
    </Column>
  );
}
