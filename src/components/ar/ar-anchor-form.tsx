'use client'

import { useState, useCallback } from 'react'
import { useCreateARAnchor } from '@/app/lib/mutations'
import { analyzeCapturedFrame } from '@/app/actions/ai-frame'
import { useARSessionContext } from './ar-session-manager'
import { Button } from '@/components/ui/button'
import type { ReferenceEvidence } from '@/app/lib/ar/capture-reference'
import { gsdFromReference } from '@/app/lib/capture/geometry'
import type { ARPose, DamageType, SeverityLevel } from '@/app/types'
import type { CaptureLocationPayload } from './use-capture-location'

interface ARAnchorFormProps {
  sessionId: string
  inspectionId: string
  hitPose?: ARPose | null
  captureEvidence: () => ReferenceEvidence | null
  /** Latest device position at the moment of saving, when location is on. */
  getLocation?: () => CaptureLocationPayload | undefined
  onSaved?: () => void
}

const damageTypes: DamageType[] = ['crack', 'corrosion', 'spalling', 'deformation', 'leakage', 'none']
const severities: SeverityLevel[] = ['low', 'medium', 'high', 'critical']

const labelMap: Record<DamageType, string> = {
  crack: 'Surface Tension Crack',
  spalling: 'Concrete Spalling & Void',
  corrosion: 'Reinforcement Corrosion',
  leakage: 'Seepage & Efflorescence',
  deformation: 'Structural Deflection',
  none: 'Structural Member',
}

export function ARAnchorForm({ sessionId, inspectionId, hitPose, captureEvidence, getLocation, onSaved }: ARAnchorFormProps) {
  const createAnchor = useCreateARAnchor()
  const { activeMode } = useARSessionContext()
  const evidenceUnavailable = activeMode === 'webxr'

  const [label, setLabel] = useState('Structural Marker')
  const [damageType, setDamageType] = useState<DamageType>('crack')
  const [severity, setSeverity] = useState<SeverityLevel>('medium')
  const [notes, setNotes] = useState('')
  const [snapshot, setSnapshot] = useState<string | null>(null)
  const [capturedPose, setCapturedPose] = useState<ARPose | null>(null)
  const [capturedObservedWidthPx, setCapturedObservedWidthPx] = useState<number | null>(null)
  const [isScanningAI, setIsScanningAI] = useState(false)
  const [scanError, setScanError] = useState<string | null>(null)

  const activePose = capturedPose || hitPose

  const handleCaptureSnapshot = useCallback(() => {
    const evidence = captureEvidence()
    if (!evidence) {
      setScanError('Keep the printed reference visible and aim at the point before capturing.')
      return
    }
    setSnapshot(evidence.snapshotDataUrl)
    setCapturedPose(evidence.pose)
    setCapturedObservedWidthPx(evidence.observedWidthPx)
    setScanError(null)
  }, [captureEvidence])

  const handleAICameraScan = async () => {
    setScanError(null)
    const evidence = captureEvidence()
    if (!evidence) {
      setScanError('Keep the printed reference visible in the frame before analyzing the marked point.')
      return
    }
    const frame = evidence.snapshotDataUrl
    setSnapshot(frame)
    setCapturedPose(evidence.pose)
    setCapturedObservedWidthPx(evidence.observedWidthPx)
    setIsScanningAI(true)

    try {
      const result = await analyzeCapturedFrame({ inspectionId, dataUrl: frame })

      if (!result) {
        setNotes('Heuristic analysis: no defect pattern detected in this frame.')
        return
      }

      setDamageType(result.damageType)
      setSeverity(result.severity)
      setLabel(labelMap[result.damageType])
      setNotes(
        `Heuristic edge/colour analysis (non-ML): ${result.damageType} at ${(
          result.confidence * 100
        ).toFixed(0)}% confidence. Not a trained classifier.`
      )
    } catch (err) {
      setScanError(err instanceof Error ? err.message : 'Frame analysis failed')
    } finally {
      setIsScanningAI(false)
    }
  }

  const handleSubmit = async (event: React.FormEvent) => {
    event.preventDefault()
    setScanError(null)

    try {
      const currentEvidence = captureEvidence()
      if (!currentEvidence) throw new Error('Reference tracking was lost. Show the printed target before saving.')
      const freshPose = currentEvidence?.pose
      if (!freshPose?.reference) throw new Error('Reference tracking was lost. Show the printed target before saving.')
      const pose = snapshot && capturedPose ? capturedPose : freshPose
      if (pose.reference?.target.id !== freshPose.reference.target.id) {
        throw new Error('The captured photo uses another target. Retake it for the visible reference.')
      }
      const evidence = snapshot || currentEvidence.snapshotDataUrl
      // Metric scale only exists while the printed target is measurable.
      // The uploaded photo may be an earlier capture, so its own reference
      // span is what converts to millimetres.
      const observedWidthPx = snapshot ? capturedObservedWidthPx : currentEvidence.observedWidthPx
      const gsdMmPerPx =
        freshPose.reference && observedWidthPx && observedWidthPx > 0
          ? gsdFromReference(freshPose.reference.target.sizeMm, observedWidthPx)
          : undefined
      await createAnchor.mutateAsync({
        sessionId,
        inspectionId,
        label,
        pose,
        damageType,
        severity,
        notes,
        snapshotDataUrl: evidence,
        gsdMmPerPx,
        scaleSource: freshPose.reference ? 'printed_reference' : 'unknown',
        location: getLocation?.(),
      })

      setSnapshot(null)
      setCapturedPose(null)
      setCapturedObservedWidthPx(null)
      onSaved?.()
    } catch (err) {
      setScanError(err instanceof Error ? err.message : 'Could not save the anchor')
    }
  }

  return (
    <form
      onSubmit={handleSubmit}
      className="bg-white p-5 sm:p-6 rounded-lg sm:rounded-lg border border-slate-200 space-y-4"
    >
      <div className="flex flex-col items-start border-b border-slate-200 pb-3 gap-3">
        <div className="flex items-center gap-2">
          <span className="h-2 w-2 rounded-full bg-emerald-500 animate-pulse" />
          <h4 className="text-xs sm:text-xs font-semibold text-slate-800 tracking-[0.2em]">
            Inspection marker details
          </h4>
        </div>
        <button
          type="button"
          onClick={handleAICameraScan}
              disabled={isScanningAI || evidenceUnavailable || createAnchor.isPending || !hitPose?.reference}
          className="w-full text-xs font-semibold text-blue-600 hover:text-primary-strong bg-primary/10 hover:bg-primary/15 px-3 py-2 rounded-md transition-colors min-h-[44px] disabled:opacity-50 disabled:cursor-not-allowed"
        >
          {isScanningAI ? 'Analyzing…' : 'Analyze Frame (heuristic)'}
        </button>
      </div>

      {scanError && (
        <p role="alert" className="text-xs font-semibold text-red-600 bg-red-50 p-3 rounded-md border border-red-100">
          {scanError}
        </p>
      )}

      {/* Surface Coordinate Telemetry */}
      <div className="bg-slate-50 rounded-md p-3 border border-slate-200 text-xs">
        <div className="flex justify-between text-slate-500 font-semibold mb-1">
          <span>Printed reference</span>
          <span className={hitPose ? 'text-emerald-600 font-semibold' : 'text-amber-600 font-semibold'}>
            {hitPose ? 'Tracked' : 'Find target'}
          </span>
        </div>
        <div className="font-mono text-slate-700 font-semibold tabular-nums">
          {activePose?.reference?.target.label || 'Scan a reference target to place a marker.'}
          {snapshot && <p className="mt-1 text-xs font-normal text-slate-600">Photo and marked point are locked together. Retake the frame to change the point.</p>}
        </div>
      </div>

      <fieldset disabled={isScanningAI || createAnchor.isPending} className="space-y-3.5">
        <div>
          <label
            htmlFor="ar-anchor-label"
            className="block text-xs font-semibold text-primary mb-1 ml-1"
          >
            Marker label
          </label>
          <input
            id="ar-anchor-label"
            value={label}
            onChange={(e) => setLabel(e.target.value)}
            className="w-full rounded-md border border-input px-3 py-2.5 text-base sm:text-sm font-semibold bg-slate-50 outline-none focus:ring-2 focus:ring-primary/20 min-h-[44px]"
            required
          />
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <div>
            <label
              htmlFor="ar-anchor-damage-type"
              className="block text-xs font-semibold text-primary mb-1 ml-1"
            >
              Damage Type
            </label>
            <select
              id="ar-anchor-damage-type"
              value={damageType}
              onChange={(e) => setDamageType(e.target.value as DamageType)}
              className="w-full rounded-md border border-input px-3 py-2.5 text-base sm:text-sm font-semibold bg-slate-50 outline-none focus:ring-2 focus:ring-primary/20 min-h-[44px]"
            >
              {damageTypes.map((t) => (
                <option key={t} value={t}>
                  {t.toUpperCase()}
                </option>
              ))}
            </select>
          </div>

          <div>
            <label
              htmlFor="ar-anchor-severity"
              className="block text-xs font-semibold text-primary mb-1 ml-1"
            >
              Severity
            </label>
            <select
              id="ar-anchor-severity"
              value={severity}
              onChange={(e) => setSeverity(e.target.value as SeverityLevel)}
              className="w-full rounded-md border border-input px-3 py-2.5 text-base sm:text-sm font-semibold bg-slate-50 outline-none focus:ring-2 focus:ring-primary/20 min-h-[44px]"
            >
              {severities.map((s) => (
                <option key={s} value={s}>
                  {s.toUpperCase()}
                </option>
              ))}
            </select>
          </div>
        </div>

        <div>
          <label
            htmlFor="ar-anchor-notes"
            className="block text-xs font-semibold text-primary mb-1 ml-1"
          >
            Field Notes / Context
          </label>
          <input
            id="ar-anchor-notes"
            value={notes}
            onChange={(e) => setNotes(e.target.value)}
            placeholder="e.g., Near column C3 joint intersection..."
            className="w-full rounded-md border border-input px-3 py-2.5 text-base sm:text-sm font-semibold bg-slate-50 outline-none focus:ring-2 focus:ring-primary/20 min-h-[44px]"
          />
        </div>

        {/* Camera Snapshot Attachment Section */}
        <div className="bg-slate-50 p-3 rounded-md border border-slate-200/80 space-y-2">
          <div className="flex flex-col items-start gap-3">
            <span className="text-xs font-semibold text-slate-600">
              {snapshot ? 'Camera snapshot attached' : 'Visual frame evidence'}
            </span>
            <button
              type="button"
              onClick={handleCaptureSnapshot}
              disabled={evidenceUnavailable}
              className="w-full text-xs font-semibold text-emerald-700 bg-emerald-100/80 hover:bg-emerald-200 px-3 py-2 rounded-lg transition-colors min-h-[44px] disabled:opacity-50 disabled:cursor-not-allowed"
            >
              {snapshot ? 'Retake frame' : 'Capture frame'}
            </button>
          </div>

          {evidenceUnavailable && (
            <p className="text-xs font-medium text-amber-800 bg-amber-50 border border-amber-200 rounded-lg p-2.5">
              Immersive WebXR does not expose the camera frame. Use{' '}
              <span className="font-semibold">Use camera instead</span> above to capture evidence or run
              analysis.
            </p>
          )}

          {snapshot ? (
            <div className="flex items-center gap-3 pt-1">
              <img
                src={snapshot}
                alt="Captured visual evidence"
                className="w-16 h-16 rounded-md object-cover border-2 border-emerald-500 shrink-0"
              />
              <div className="text-xs text-slate-500 leading-tight">
                <span className="font-semibold text-emerald-600">Frame staged.</span> It will be re-encoded
                and stored privately, then linked to this anchor.
              </div>
            </div>
          ) : (
            <p className="text-xs text-slate-500 font-medium">
              Capture a freeze frame of the inspected surface. Analysis is a deterministic heuristic,
              not a trained model.
            </p>
          )}
        </div>
      </fieldset>

      <Button
        type="submit"
        disabled={createAnchor.isPending || !hitPose?.reference || isScanningAI}
        className="w-full text-xs font-semibold tracking-[0.15em] py-3.5 h-auto min-h-[44px] rounded-md"
      >
        {createAnchor.isPending ? 'Saving marker…' : 'Save marker + evidence'}
      </Button>
    </form>
  )
}
