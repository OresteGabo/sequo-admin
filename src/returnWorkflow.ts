import { canRecordRefundInstruction, refundInstructionState, type RefundInstructionRecord } from './refundInstructionState.ts'

export type ReturnAction = 'collection' | 'receipt' | 'inspection' | 'refund'
export type ReturnHistoryEvent = {
  action: string
  createdAt: string
  actorUserId?: string | null
  actorReference?: string | null
  metadata?: string | null
}

type ReturnWorkflowRecord = RefundInstructionRecord & {
  requestedAt: string
  requestedRefundCfa: number
  droppedAt?: string | null
  collectedBySequoAt?: string | null
  collectingOperatorId?: string | null
  collectingOperatorReference?: string | null
  collectionMetadata?: string | null
  receivedBySequoAt?: string | null
  receivingOperatorId?: string | null
  receivingOperatorReference?: string | null
  receiptConditionAssessment?: string | null
  inspectedAt?: string | null
  inspectingOperatorId?: string | null
  inspectingOperatorReference?: string | null
  inspectionDecision?: string | null
  conditionAssessment?: string | null
  responsibility?: string | null
  history?: ReturnHistoryEvent[]
  refundInstruction?: (NonNullable<RefundInstructionRecord['refundInstruction']> & {
    requestedAt: string
    requestedByUserId?: string | null
    requestedByReference?: string | null
  }) | null
}

export function awaitsReturnInspection(record: Pick<ReturnWorkflowRecord, 'status' | 'inspectionDecision'>): boolean {
  return record.status === 'ReceivedBySequo' && !record.inspectionDecision
}

export function nextReturnAction(record: ReturnWorkflowRecord, canOperate: boolean): ReturnAction | null {
  if (!canOperate) return null
  if (record.status === 'DroppedAtRelay' && record.droppedAt && !record.collectedBySequoAt) return 'collection'
  if (record.status === 'CollectedBySequo' && record.collectedBySequoAt && !record.receivedBySequoAt) return 'receipt'
  if (awaitsReturnInspection(record) && record.receivedBySequoAt) return 'inspection'
  if (record.status === 'ReceivedBySequo' && record.receivedBySequoAt && record.inspectionDecision === 'ACCEPTED' &&
      record.inspectedAt && record.inspectingOperatorId && record.conditionAssessment && record.responsibility &&
      record.requestedRefundCfa > 0 && canRecordRefundInstruction(record)) return 'refund'
  return null
}

/** Present server history once, using recorded milestone timestamps for older cases. */
export function returnTimeline(record: ReturnWorkflowRecord): ReturnHistoryEvent[] {
  const history = record.history ?? []
  const instruction = refundInstructionState(record) === 'REQUESTED' ? record.refundInstruction : null
  const milestones = [
    { action: 'RETURN_REQUESTED', createdAt: record.requestedAt },
    { action: 'RELAY_DROPOFF', createdAt: record.droppedAt },
    { action: 'SEQUO_COLLECTION', createdAt: record.collectedBySequoAt, actorUserId: record.collectingOperatorId,
      actorReference: record.collectingOperatorReference, metadata: record.collectionMetadata },
    { action: 'PHYSICAL_RECEIPT', createdAt: record.receivedBySequoAt, actorUserId: record.receivingOperatorId,
      actorReference: record.receivingOperatorReference, metadata: record.receiptConditionAssessment },
    { action: 'CONDITION_INSPECTION', createdAt: record.inspectedAt, actorUserId: record.inspectingOperatorId,
      actorReference: record.inspectingOperatorReference, metadata: record.conditionAssessment },
    { action: 'REFUND_INSTRUCTION', createdAt: instruction?.requestedAt, actorUserId: instruction?.requestedByUserId,
      actorReference: instruction?.requestedByReference },
  ]
  const recordedActions = new Set(history.map(event => event.action))
  const fallback = milestones.flatMap(({ createdAt, ...event }) =>
    createdAt && !recordedActions.has(event.action) ? [{ ...event, createdAt }] : [])
  return [...fallback, ...history].sort((a, b) => Date.parse(a.createdAt) - Date.parse(b.createdAt))
}
