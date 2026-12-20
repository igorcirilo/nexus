// O treino, a água e a dieta pertencem à conta ativa, mesmo num PWA partilhado.
const prefix = (userId: string) => `nexus-corpo:${userId}:`
export const dietPlanKey = (userId: string) => prefix(userId) + 'diet-plan'
export const workoutKey = (userId: string, today: string) => prefix(userId) + today
export const waterKey = (userId: string, today: string) => prefix(userId) + 'water-' + today

export function readDaySelection(userId: string, today: string): {
  planId: string; sectionIdx: number; sectionTitle: string
} | null {
  try {
    const stored = localStorage.getItem(workoutKey(userId, today))
    return stored ? JSON.parse(stored) : null
  } catch {
    return null
  }
}

export function clearBodyStorage(userId: string, before?: string) {
  const scope = prefix(userId)
  for (let i = localStorage.length - 1; i >= 0; i--) {
    const key = localStorage.key(i)
    if (!key?.startsWith(scope)) continue
    const date = key.slice(scope.length).match(/^(?:water-)?(\d{4}-\d{2}-\d{2})$/)?.[1]
    if (!before || (date && date < before)) localStorage.removeItem(key)
  }
}
