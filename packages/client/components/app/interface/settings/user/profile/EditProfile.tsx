import { useClient } from "@revolt/client";
import { createOwnProfileResource } from "@revolt/client/resources";

import { GroupPhotos } from "./GroupPhotosPanel";
import { UserProfileEditor } from "./UserProfileEditor";

/**
 * Edit profile
 *
 * Konkord: one card (banner, photo and name as the others see them) with
 * the buttons under it, then the list of groups (name and photo in one
 * group only), then the texts. The page used to show the banner three times
 * and the groups twice.
 */
export function EditProfile() {
  const client = useClient();
  const profile = createOwnProfileResource();

  return (
    <UserProfileEditor
      user={client().user!}
      profile={profile.data}
      underPictures={<GroupPhotos />}
    />
  );
}
