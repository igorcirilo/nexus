import { it, expect } from 'vitest'
import { clearBodyStorage, dietPlanKey, readDaySelection, waterKey, workoutKey } from '@/lib/body-storage'

it('separa os dados de Corpo por perfil e só limpa a conta selecionada', () => {
  const today = '2026-04-01'
  localStorage.clear()
  localStorage.setItem(workoutKey('a', today), JSON.stringify({ planId:'a1' }))
  localStorage.setItem(waterKey('a', '2026-03-31'), '4')
  localStorage.setItem(dietPlanKey('a'), 'dieta')
  localStorage.setItem(waterKey('b', today), '2')
  clearBodyStorage('a', today)
  expect(localStorage.getItem(waterKey('a', '2026-03-31'))).toBeNull()
  expect(readDaySelection('a', today)?.planId).toBe('a1')
  expect(readDaySelection('b', today)).toBeNull()
  expect(localStorage.getItem(dietPlanKey('a'))).toBe('dieta')
  clearBodyStorage('a')
  expect(localStorage.length).toBe(1)
  expect(localStorage.getItem(waterKey('b', today))).toBe('2')
})
