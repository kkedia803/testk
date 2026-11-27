import type { ExceptionState, ExceptionStatus } from "../domain/types";

export type WorkflowAction =
  | { type: "status"; to: ExceptionStatus; note?: string }
  | { type: "comment"; text: string }
  | { type: "escalate"; to: string; note?: string }
  | { type: "assign"; to: string };

const ALLOWED: Record<ExceptionStatus, ExceptionStatus[]> = {
  open: ["in_review", "escalated", "resolved"],
  in_review: ["open", "escalated", "resolved"],
  escalated: ["in_review", "resolved"],
  resolved: ["open"],
  expected: ["resolved", "open"],
};

export const newState = (status: ExceptionStatus = "open"): ExceptionState => ({ status, comments: [], history: [] });

export function canTransition(from: ExceptionStatus, to: ExceptionStatus): boolean {
  return ALLOWED[from].includes(to);
}

let counter = 0;
const cid = () => `c_${Date.now().toString(36)}_${(counter++).toString(36)}`;

/** Pure reducer. Throws on an invalid transition so callers can surface the message. */
export function applyAction(state: ExceptionState, action: WorkflowAction, actor: string, at: string = new Date().toISOString()): ExceptionState {
  const next: ExceptionState = { ...state, comments: [...state.comments], history: [...state.history] };
  switch (action.type) {
    case "status": {
      if (!canTransition(state.status, action.to)) throw new Error(`Cannot move an exception from '${state.status}' to '${action.to}'.`);
      next.history.push({ at, from: state.status, to: action.to, note: action.note });
      next.status = action.to;
      if (action.note) next.comments.push({ id: cid(), at, author: actor, text: action.note });
      return next;
    }
    case "escalate": {
      if (!action.to.trim()) throw new Error("Choose who to escalate to.");
      if (!canTransition(state.status, "escalated")) throw new Error(`Cannot escalate an exception that is '${state.status}'.`);
      next.history.push({ at, from: state.status, to: "escalated", note: `Escalated to ${action.to}${action.note ? `: ${action.note}` : ""}` });
      next.status = "escalated";
      next.escalatedTo = action.to;
      next.comments.push({ id: cid(), at, author: actor, text: `Escalated to ${action.to}${action.note ? `: ${action.note}` : ""}` });
      return next;
    }
    case "comment": {
      if (!action.text.trim()) throw new Error("Comment is empty.");
      next.comments.push({ id: cid(), at, author: actor, text: action.text.trim() });
      return next;
    }
    case "assign": {
      next.assignee = action.to;
      next.history.push({ at, from: state.status, to: state.status, note: `Assigned to ${action.to}` });
      return next;
    }
  }
}
