// The day it is on the reader's own clock, as it is typed into Chronos: "1 January 2027" (the Today button, and #chronos=today).
const MONTHS = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];
export const sayToday = now => `${now.getDate()} ${MONTHS[now.getMonth()]} ${now.getFullYear()}`;
