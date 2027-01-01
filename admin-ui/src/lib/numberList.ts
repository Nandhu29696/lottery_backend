/** "2027, 2000 1234" → ["2027", "2000", "1234"], each once. */
export const parseNumbers = (text?: string | null) => [...new Set((text ?? '').split(/[\s,;]+/).filter(Boolean))];
