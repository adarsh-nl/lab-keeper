import { cronJobs } from 'convex/server';
import { internal } from './_generated/api';

const crons = cronJobs();

crons.interval('sweep overdue loans', { hours: 1 }, internal.reminders.sweepOverdue);

export default crons;
