import { verifyTeamMember } from "@/lib/dal";
import { NotificationsPanel } from "./panel";

export default async function NotificationsSettingsPage() {
  await verifyTeamMember();
  return <NotificationsPanel publicKey={process.env.NEXT_PUBLIC_VAPID_PUBLIC_KEY ?? null} />;
}
