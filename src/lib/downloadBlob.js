/** Сваля файл; в апликацията за телефон отваря „Сподели“, защото там няма сваляне. */
export async function downloadBlob(blob, filename) {
  if (import.meta.env?.MODE === 'native') return (await import('./native')).shareFile(blob, filename)
  const link = document.createElement('a')
  link.href = URL.createObjectURL(blob)
  link.download = filename
  link.click()
  URL.revokeObjectURL(link.href)
}
