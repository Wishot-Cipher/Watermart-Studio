interface StepProgressProps {
  currentStep: number
  totalSteps?: number
}

export default function StepProgress({ currentStep, totalSteps = 4 }: StepProgressProps) {
  return (
    <div
      className="flow-step-progress"
      role="progressbar"
      aria-label={`Step ${currentStep} of ${totalSteps}`}
      aria-valuemin={1}
      aria-valuemax={totalSteps}
      aria-valuenow={currentStep}
    >
      {Array.from({ length: totalSteps }, (_, index) => {
        const step = index + 1
        const state = step < currentStep ? 'is-complete' : step === currentStep ? 'is-current' : ''
        return <span key={step} className={state} aria-hidden="true" />
      })}
    </div>
  )
}
