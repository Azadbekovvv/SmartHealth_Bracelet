export type Message = { id: number; role: 'user' | 'assistant'; text: string }

export function delivered(messages: Message[], after: number | null, text: string) {
  const index = after === null ? 0 : messages.findIndex((message) => message.id === after) + 1
  if (after !== null && index === 0) return false
  const [question, reply] = messages.slice(index, index + 2)
  return question?.role === 'user' && question.text === text && reply?.role === 'assistant'
}

export function messageBlocks(text: string) {
  return text.split(/(```[^\n]*\n[\s\S]*?(?:```|$))/g).filter(Boolean).map((part) => {
    if (!part.startsWith('```')) return { text: part.trim(), code: false }
    const newline = part.indexOf('\n')
    return { text: part.slice(newline + 1).replace(/```$/, '').trimEnd(), code: true }
  }).filter((part) => part.text)
}
