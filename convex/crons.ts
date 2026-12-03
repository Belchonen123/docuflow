import { cronJobs } from "convex/server";
import { internal } from "./_generated/api";

/**
 * Scheduled jobs (Convex cron). Deploy with `npx convex deploy`.
 *
 * Dev manual run:
 *   npx convex run internal/reminders/checkAndSendReminders
 */
const crons = cronJobs();

crons.interval(
  "check-signing-reminders",
  { minutes: 15 },
  internal.reminders.checkAndSendReminders,
  {},
);

export default crons;
