/// <reference types="blue-os" />
type Prompt = typeof import('@blueos.window.prompt')

declare const global: {
  prompt: Prompt
  __fitnessSummarySessionId?: number | null
  __fitnessTemplateId?: number | null
  __fitnessInitialExerciseId?: number | null
  __fitnessXlinkState?: Record<string, unknown>
  __fitnessDbRaw?: string
  __fitnessDbRev?: number
}

declare const Promise: typeof Promise
