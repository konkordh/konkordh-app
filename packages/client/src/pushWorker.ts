/// <reference lib="webworker" />
import { pushBody } from "./pushText";

declare let self: ServiceWorkerGlobalScope;

interface ChannelPartial {
  channel_type: string;
  name?: string;
}

interface StoatPushNotification {
  title?: string;
  author?: string;
  body: string;
  icon?: string;
  image?: string;
  channel?: ChannelPartial;
  url?: string;
}

const scope = new URL(self.registration.scope),
  root = scope.origin,
  userId = scope.pathname.slice(scope.pathname.lastIndexOf("@") + 1, -1);

self.addEventListener("notificationclick", (event) => {
  event.notification.close();
  if (typeof event.notification.data === "string") {
    event.waitUntil(self.clients.openWindow(event.notification.data));
  }
});

self.addEventListener("push", (event) => {
  if (!event.data) return;
  const notif: StoatPushNotification = JSON.parse(event.data.text());

  // Konkord: our name where Stoat's was
  notif.title ||= notif.channel
    ? notif.channel.channel_type === "DirectMessage"
      ? notif.author || "Konkordh"
      : `${notif.author} em ${notif.channel.name}`
    : "Konkordh";

  //Redirect instance URL
  const url = notif.url && new URL(notif.url);
  notif.url = `${root}${url ? `/i/${url.host}${url.pathname}/` : "/app"}#uid=${userId}`;

  event.waitUntil(
    self.registration.showNotification(notif.title, {
      icon: notif.icon,
      // Konkord: Stoat's English texts in Portuguese
      body: pushBody(notif.body, notif.author, notif.image),
      data: notif.url,
    }),
  );
});
