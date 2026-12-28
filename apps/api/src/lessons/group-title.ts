/** "فقه، 6 طلاب": the group's name and how many students it has (Arabic number words for 1 and 2). */
export function groupTitle(name: string, count: number): string {
  const students = count === 1 ? 'طالب واحد' : count === 2 ? 'طالبان' : count >= 11 ? `${count} طالبًا` : `${count} طلاب`;
  return `${name}، ${students}`;
}
