import dayjs from "dayjs";

/** The Monday of `date`'s week (weeks run Monday to Sunday). */
export const mondayOf = (date) => {
  const d = dayjs(date);
  return d.subtract((d.day() + 6) % 7, "day");
};
