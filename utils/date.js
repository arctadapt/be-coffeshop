let self = {};

const days = [
  'Sunday',
  'Monday',
  'Tuesday',
  'Wednesday',
  'Thursday',
  'Friday',
  'Saturday',
];

self.getCurrentDay = (now = new Date()) => days[now.getDay()];

self.getCurrentTime = (now = new Date()) => now.toTimeString().slice(0, 8);

// Combine the calendar day of `date` with a "HH:mm[:ss]" time string.
self.combineDateAndTime = (date, timeStr) =>
  new Date(`${new Date(date).toDateString()} ${timeStr}`);

self.isSameDay = (a, b) =>
  new Date(a).toDateString() === new Date(b).toDateString();

self.checkRangeTime = (startTimeStr, endTimeStr, now = new Date()) => {
  const startTime = self.combineDateAndTime(now, startTimeStr);
  const endTime = self.combineDateAndTime(now, endTimeStr);

  return now.getTime() >= startTime.getTime() && now.getTime() <= endTime.getTime();
};

// A shift (master_shift row) covers a date range when both ends fall on the
// shift's weekday and inside its start/end time.
self.isRangeWithinShift = (shift, startDate, endDate) => {
  if (!self.isSameDay(startDate, endDate)) return false;

  return (
    shift.day === self.getCurrentDay(new Date(startDate)) &&
    shift.start_time <= self.getCurrentTime(new Date(startDate)) &&
    shift.end_time >= self.getCurrentTime(new Date(endDate))
  );
};

module.exports = self;
