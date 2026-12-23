import { createFormControl, createFormGroup, IFormGroup } from "solid-forms";
import { createEffect, createSignal, JSX, on, onCleanup, Show } from "solid-js";

import { Trans, useLingui } from "@lingui/solid/macro";
import { useQueryClient } from "@tanstack/solid-query";
import { API, Server, File as StoatFile, User, UserProfile } from "@stoat/lib";

import { useClient } from "@revolt/client";
import { useInstance } from "@revolt/instance";
import { useModals } from "@revolt/modal";
import {
  Button,
  CategoryButton,
  CircularProgress,
  Column,
  Form2,
  Symbol,
  Text,
} from "@revolt/ui";

import { cropProcess } from "@revolt/modal/modals/CropProcess";
import { BannerPreview } from "@revolt/modal/modals/decorate/BannerPreview";
import {
  downloadFile,
  keepOriginal,
  originalKey,
} from "@revolt/modal/modals/decorate/pictures";
import { forgetProfile } from "@revolt/ui/components/features/profiles/profileCache";
import { css } from "styled-system/css";

import { useSettingsNavigation } from "../../Settings";

import { groupsWithOwnPhoto, namesText } from "./groupPhotos";

type AttachedControl<T> = {
  name: string;
  value: T;
};

interface Props {
  user: User;
  profile?: UserProfile;
  attach?: AttachedControl<unknown>[];
  onSubmit?: (g: IFormGroup) => void;
  onReset?: (g: IFormGroup) => void;
  children?: (g: IFormGroup) => JSX.Element;
  /** Konkord: shown right under the photo and banner (the groups' list) */
  underPictures?: JSX.Element;
}

export function UserProfileEditor(props: Props) {
  const { t } = useLingui();
  const client = useClient();
  const queryClient = useQueryClient();
  const instance = useInstance();
  const { navigate } = useSettingsNavigation();
  const { showError } = useModals();

  /* eslint-disable solid/reactivity */
  const editGroup = createFormGroup({
    displayName: createFormControl(props.user.displayName),
    // username: createFormControl(props.user.username),
    avatar: createFormControl<string | File[] | null>(
      props.user.animatedAvatarURL,
    ),
    pronouns: createFormControl<string>(props.user.pronouns),
    banner: createFormControl<string | File[] | null>(null),
    bio: createFormControl(""),
    ...(props.attach
      ? props.attach.reduce(
          (attached, toAttach) => ({
            [toAttach.name]: createFormControl(toAttach.value),
            ...attached,
          }),
          {},
        )
      : {}),
  });
  /* eslint-enable solid/reactivity */

  const [initialBio, setInitialBio] = createSignal<readonly [string]>();
  // Konkord: a failed "download photo / banner"
  const [downloadError, setDownloadError] = createSignal<string | null>(null);
  // Konkord: groups still showing another photo after a new one was saved
  const [elsewhere, setElsewhere] = createSignal<Server[]>([]);
  const [elsewhereBusy, setElsewhereBusy] = createSignal(false);
  const [elsewhereFailed, setElsewhereFailed] = createSignal(false);
  const useNewPhotoThere = () => {
    setElsewhereBusy(true);
    setElsewhereFailed(false);
    const groups = elsewhere();
    void Promise.allSettled(
      groups.map(
        (group) =>
          group.member?.edit({ remove: ["Avatar"] }) ??
          Promise.reject(new Error("left the group")),
      ),
    ).then((results) => {
      // (the ones that failed stay, to try again, and say so: a group can
      // forbid changing the photo)
      const kept = groups.filter((_, i) => results[i].status === "rejected");
      setElsewhere(kept);
      setElsewhereFailed(kept.length > 0);
      setElsewhereBusy(false);
    });
  };

  /**
   * Konkord: save the uploaded photo or banner as it is on the server
   * (a GIF stays a GIF)
   */
  function download(file: StoatFile | undefined, what: "foto" | "banner") {
    if (!file) return;
    setDownloadError(null);
    downloadFile(
      file.originalUrl,
      `konkord-${props.user.username}-${what}`,
      file.contentType,
    ).catch((e: unknown) =>
      setDownloadError(e instanceof Error ? e.message : String(e)),
    );
  }

  /** Konkord: the photo picked but not saved yet, if any */
  // Konkord: what the form holds as an address to show (a picked file or the
  // saved one); the file's address is freed when another takes its place
  const objectUrls = new Map<File, string>();
  onCleanup(() => {
    objectUrls.forEach((url) => URL.revokeObjectURL(url));
    objectUrls.clear();
  });
  const pictureUrl = (value: string | File[] | null) => {
    if (!Array.isArray(value)) return value ?? undefined;
    const file = value[0];
    if (!file) return undefined;
    let url = objectUrls.get(file);
    if (!url) {
      url = URL.createObjectURL(file);
      objectUrls.set(file, url);
    }
    return url;
  };

  const pendingAvatar = () => {
    const value = editGroup.controls.avatar.value;
    return Array.isArray(value) ? value[0] : undefined;
  };

  // Konkord: the general photo changed elsewhere (a group's photo made the
  // general one, in the list under the pictures): the card shows it, unless
  // another one was picked here and waits to be saved
  createEffect(
    on(
      () => props.user.animatedAvatarURL,
      (url) => {
        if (!editGroup.controls.avatar.isDirty)
          editGroup.controls.avatar.setValue(url);
      },
      { defer: true },
    ),
  );

  // once profile data is loaded, copy it into the form
  createEffect(
    on(
      () => props.profile,
      (profileData) => {
        if (profileData) {
          editGroup.controls.banner.setValue(
            profileData.animatedBannerURL || null,
          );

          editGroup.controls.bio.setValue(profileData.content || "");
          setInitialBio([profileData.content || ""]);
        }
      },
    ),
  );

  function onReset() {
    editGroup.controls.displayName.setValue(props.user.displayName);
    editGroup.controls.avatar.setValue(props.user.animatedAvatarURL);
    editGroup.controls.pronouns.setValue(props.user.pronouns || "");

    if (props.profile) {
      editGroup.controls.banner.setValue(
        props.profile.animatedBannerURL || null,
      );
      editGroup.controls.bio.setValue(props.profile.content || "");
      setInitialBio([props.profile.content || ""]);
    }

    if (props.onReset) {
      props.onReset(editGroup);
    }
  }

  async function onSubmit() {
    // Konkord: the uploaded picture, to keep its original once saved
    let uploadedPicture: { picked: File; id: string } | undefined;
    const changes: API.DataEditUser = {
      remove: [],
    };

    if (editGroup.controls.displayName.isDirty) {
      if (!editGroup.controls.displayName.value) {
        changes.remove!.push("DisplayName");
      } else {
        changes.display_name = editGroup.controls.displayName.value.trim();
      }
    }

    if (editGroup.controls.avatar.isDirty) {
      if (!editGroup.controls.avatar.value) {
        changes.remove!.push("Avatar");
      } else if (Array.isArray(editGroup.controls.avatar.value)) {
        const picked = editGroup.controls.avatar.value[0];
        changes.avatar = await client().uploadFile(
          "avatars",
          picked,
          instance.mediaUrl,
        );
        uploadedPicture = { picked, id: changes.avatar };
      }
    }

    if (editGroup.controls.pronouns.isDirty) {
      if (!editGroup.controls.pronouns.value) {
        changes.remove?.push("Pronouns");
      } else {
        changes.pronouns = editGroup.controls.pronouns.value.trim();
      }
    }

    if (editGroup.controls.bio.isDirty) {
      if (!editGroup.controls.bio.value) {
        changes.remove!.push("ProfileContent");
      } else {
        changes.profile ??= {};
        changes.profile.content = editGroup.controls.bio.value;
      }
    }

    let newBannerUrl: string | null = null;

    if (editGroup.controls.banner.isDirty) {
      if (!editGroup.controls.banner.value) {
        changes.remove!.push("ProfileBackground");
      } else if (Array.isArray(editGroup.controls.banner.value)) {
        changes.profile ??= {};
        changes.profile.background = await client().uploadFile(
          "backgrounds",
          editGroup.controls.banner.value[0],
          instance.mediaUrl,
        );

        newBannerUrl = `${instance.mediaUrl}/backgrounds/${changes.profile.background}`;
      } else {
        newBannerUrl = editGroup.controls.banner.value;
      }
    }

    await props.user.edit(changes);

    // Konkord: keep the photo under its frame (only now that the change
    // is saved), to change the frame later
    if (uploadedPicture)
      keepOriginal(
        originalKey(props.user.id, "avatar"),
        uploadedPicture.picked,
        uploadedPicture.id,
      ).catch(() => {});
    // (only one's own: a bot's editor uses this too, and the groups' list
    // is the account's)
    if (changes.avatar && props.user.self)
      setElsewhere(
        groupsWithOwnPhoto(client().servers.filter((group) => !!group.member)),
      );

    if (
      (editGroup.controls.banner.isDirty || editGroup.controls.bio.isDirty) &&
      props.profile
    ) {
      forgetProfile(props.user.id);
      queryClient.setQueryData(["profile", props.user.id], {
        ...props.profile,
        animatedBannerURL: newBannerUrl,
        bannerURL: newBannerUrl,
        content: editGroup.controls.bio.value,
      });
    }

    if (props.onSubmit) {
      props.onSubmit(editGroup);
    }
  }

  const save = Form2.useSubmitHandler(editGroup, onSubmit, onReset);
  // Konkord: a failed save left the button greyed out and no message (as on
  // the group's page, server/Overview.tsx)
  const submit = async (event: Event) => {
    const saved = await save(event);
    if (!saved && editGroup.errors?.error) {
      showError(editGroup.errors.error);
      editGroup.setErrors(null);
    }
    return saved;
  };

  /**
   * Konkord: a photo of the account's own, or one just picked (with none,
   * the control holds the default picture: nothing to remove or adjust)
   */
  const hasPhoto = () => {
    const value = editGroup.controls.avatar.value;
    return Array.isArray(value) || Boolean(value && props.user.avatar);
  };

  return (
    <form onSubmit={submit}>
      <Column>
        {/* Konkord: one card, as the profile shows to the others (the banner
            with the photo and the name over it), changing as things are
            picked; the buttons under it change, adjust, save or remove */}
        <BannerPreview
          wide
          src={pictureUrl(editGroup.controls.banner.value)}
          avatar={
            pictureUrl(editGroup.controls.avatar.value) ??
            props.user.defaultAvatarURL
          }
          name={editGroup.controls.displayName.value || props.user.username}
          tag={`${props.user.username}#${props.user.discriminator}`}
        />
        <div class={pictureRow}>
          <span class={pictureLabel}>Foto</span>
          <Form2.FileInput
            control={editGroup.controls.avatar}
            accept="image/*"
            asButtons={{ pick: "Trocar", remove: "Remover" }}
            allowRemoval={hasPhoto()}
            maxSize={instance.limits().file_upload_size_limits["avatars"]}
            process={cropProcess({
              ratio: 1,
              ratioLabel: t`Square`,
              allowModeToggle: false,
              dialogTitle: t`Crop Avatar`,
              circularMask: true,
              // Konkord: no rings on the photo any more: the
              // customizations do that, around any photo
              decorate: false,
            })}
          />
          <Show when={props.user.avatar}>
            <Button
              variant="text"
              size="sm"
              onPress={() => download(props.user.avatar, "foto")}
            >
              Baixar
            </Button>
          </Show>
        </div>
        <div class={pictureRow}>
          <span class={pictureLabel}>Banner</span>
          <Form2.FileInput
            control={editGroup.controls.banner}
            accept="image/*"
            asButtons={{ pick: "Trocar", remove: "Remover" }}
            maxSize={instance.limits().file_upload_size_limits["backgrounds"]}
            process={cropProcess({
              ratio: 232 / 100,
              ratioLabel: t`Banner`,
              dialogTitle: t`Crop Banner`,
              // Konkord: a banner always shows in this shape;
              // a free one was only cut again where it shows
              allowModeToggle: false,
              bannerOwner: () => ({
                avatar: pictureUrl(editGroup.controls.avatar.value),
                name: props.user.displayName,
                tag: `${props.user.username}#${props.user.discriminator}`,
              }),
            })}
          />
          <Show when={props.profile?.banner}>
            <Button
              variant="text"
              size="sm"
              onPress={() => download(props.profile?.banner, "banner")}
            >
              Baixar
            </Button>
          </Show>
        </div>
        <span class={pictureHint}>
          Imagem ou vídeo (vira animação). O banner é um só por conta.
        </span>
        <Show when={downloadError()}>
          <Text class="label">{downloadError()}</Text>
        </Show>
        <Show when={elsewhere().length}>
          <div class={elsewhereNote} data-photo-elsewhere>
            <span>
              {`Foto nova salva. Em ${namesText(elsewhere().map((group) => group.name))} continua outra foto, só desse grupo.`}
            </span>
            <Button
              size="sm"
              isDisabled={elsewhereBusy()}
              onPress={useNewPhotoThere}
            >
              Usar a nova lá também
            </Button>
            <Show when={elsewhereFailed()}>
              <span>
                Não deu: o grupo pode não deixar trocar a foto. Tente de novo ou
                fale com quem cuida dele.
              </span>
            </Show>
          </div>
        </Show>
        {props.underPictures}
        <Form2.TextField
          minlength={2}
          maxlength={32}
          counter
          name="displayName"
          control={editGroup.controls.displayName}
          label={t`Display Name`}
        />
        {/* Konkord: Stoat calls this field "pronouns": 24 letters of free
            text shown on the profile card, under the name */}
        <Form2.TextField
          minlength={1}
          maxlength={24}
          counter
          name="pronouns"
          control={editGroup.controls.pronouns}
          label="Frase curta (no seu cartão e ao lado do nome)"
        />
        <Show when={!props.user.bot}>
          <CategoryButton
            icon={<Symbol>badge</Symbol>}
            action="chevron"
            description={
              <Trans>Go to account settings to edit your username</Trans>
            }
            onClick={() => navigate("account")}
          >
            <Trans>Want to change username?</Trans>
          </CategoryButton>
        </Show>
        <Text class="label">
          <Trans>Profile Bio</Trans>
        </Text>
        <Form2.TextEditor
          initialValue={initialBio()}
          control={editGroup.controls.bio}
          placeholder={t`Something cool about me...`}
        />
        {props.children?.(editGroup)}

        {/* Konkord: the photo
            changed in the card above and "Salvar" was out of sight, at the
            end of the page: with something to save, the buttons stay in
            sight and say so */}
        <div
          class={saveBar}
          data-profile-save
          data-unsaved={editGroup.isDirty ? "" : undefined}
        >
          <Show when={editGroup.isDirty}>
            <span class={saveNote}>
              {editGroup.isPending
                ? "Salvando…"
                : "Ainda não salvo: os outros só veem depois de Salvar."}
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
  );
}

const pictureRow = css({
  display: "flex",
  flexWrap: "wrap",
  alignItems: "center",
  gap: "var(--gap-sm)",
});

const pictureLabel = css({
  minWidth: "56px",
  fontSize: "13px",
  fontWeight: 600,
  color: "var(--md-sys-color-on-surface-variant)",
});

// (32px: over the fade at the end of the settings' page)
export const saveBar = css({
  display: "flex",
  alignItems: "center",
  gap: "var(--gap-md)",
  "&[data-unsaved]": {
    position: "sticky",
    bottom: "32px",
    zIndex: 2,
    padding: "var(--gap-md) var(--gap-lg)",
    borderRadius: "var(--borderRadius-xl)",
    background: "var(--md-sys-color-surface-container-highest)",
    border: "1px solid var(--md-sys-color-primary)",
    boxShadow: "0 4px 18px rgba(0, 0, 0, 0.45)",
  },
});

export const saveNote = css({
  flex: 1,
  fontSize: "13px",
  fontWeight: 600,
});

const elsewhereNote = css({
  display: "flex",
  flexWrap: "wrap",
  alignItems: "center",
  gap: "var(--gap-sm) var(--gap-md)",
  padding: "var(--gap-md)",
  borderRadius: "var(--borderRadius-lg)",
  fontSize: "13px",
  fontWeight: 600,
  background: "var(--md-sys-color-surface-container-highest)",
  border: "1px solid var(--md-sys-color-primary)",
});

const pictureHint = css({
  fontSize: "12px",
  color: "var(--md-sys-color-on-surface-variant)",
});
