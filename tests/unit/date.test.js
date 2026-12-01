const {
  getCurrentDay,
  getCurrentTime,
  combineDateAndTime,
  isSameDay,
  checkRangeTime,
  isRangeWithinShift,
} = require('../../utils/date');

describe('DATE UTILS', () => {
  const tuesdayMorning = new Date('2026-12-01T08:30:15');
  const thursdayAfternoon = new Date('2026-12-03T14:45:00');

  describe('getCurrentDay & getCurrentTime', () => {
    test('should follow the given date', () => {
      expect(getCurrentDay(tuesdayMorning)).toBe('Tuesday');
      expect(getCurrentTime(tuesdayMorning)).toBe('08:30:15');
    });

    test('should be evaluated on every call, not once on module load', () => {
      expect(getCurrentDay(tuesdayMorning)).toBe('Tuesday');
      expect(getCurrentDay(thursdayAfternoon)).toBe('Thursday');
      expect(getCurrentTime(thursdayAfternoon)).toBe('14:45:00');
    });
  });

  describe('combineDateAndTime', () => {
    test('should merge the calendar day with a time string', () => {
      const result = combineDateAndTime(thursdayAfternoon, '08:00:00');

      expect(result.getFullYear()).toBe(2026);
      expect(result.getMonth()).toBe(11);
      expect(result.getDate()).toBe(3);
      expect(result.getHours()).toBe(8);
      expect(result.getMinutes()).toBe(0);
    });
  });

  describe('isSameDay', () => {
    test('should compare calendar day only', () => {
      expect(isSameDay('2026-12-01T00:00:00', '2026-12-01T23:59:59')).toBe(true);
      expect(isSameDay('2026-12-01T23:59:59', '2026-12-02T00:00:00')).toBe(false);
    });
  });

  describe('checkRangeTime', () => {
    test('should be true when now is inside the range', () => {
      expect(checkRangeTime('08:00:00', '16:00:00', tuesdayMorning)).toBe(true);
    });

    test('should be false when now is outside the range', () => {
      expect(checkRangeTime('09:00:00', '16:00:00', tuesdayMorning)).toBe(false);
      expect(checkRangeTime('08:00:00', '12:00:00', thursdayAfternoon)).toBe(false);
    });
  });

  describe('isRangeWithinShift', () => {
    const tuesdayShift = {
      day: 'Tuesday',
      start_time: '08:00:00',
      end_time: '16:00:00',
    };

    test('should accept a range inside the shift on its weekday', () => {
      expect(
        isRangeWithinShift(
          tuesdayShift,
          '2026-12-01T09:00:00',
          '2026-12-01T15:00:00'
        )
      ).toBe(true);
    });

    test('should reject a range on another weekday', () => {
      expect(
        isRangeWithinShift(
          tuesdayShift,
          '2026-12-02T09:00:00',
          '2026-12-02T15:00:00'
        )
      ).toBe(false);
    });

    test('should reject a range that exceeds the shift hours', () => {
      expect(
        isRangeWithinShift(
          tuesdayShift,
          '2026-12-01T07:00:00',
          '2026-12-01T15:00:00'
        )
      ).toBe(false);
      expect(
        isRangeWithinShift(
          tuesdayShift,
          '2026-12-01T09:00:00',
          '2026-12-01T17:00:00'
        )
      ).toBe(false);
    });

    test('should reject a range that spans more than one day', () => {
      expect(
        isRangeWithinShift(
          tuesdayShift,
          '2026-12-01T09:00:00',
          '2026-12-02T09:00:00'
        )
      ).toBe(false);
    });
  });
});
