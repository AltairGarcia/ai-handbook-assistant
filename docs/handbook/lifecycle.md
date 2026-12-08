# Prototype lifecycle

## Expiry date
Every workspace gets an expiry date equal to the requested duration. The date is stored in the expires_on tag. Nothing runs past it without an approved extension.

## Before expiry
The owner receives an alarm when the workspace expires in 15 days or less. The owner can ask for an extension, which needs approval, or choose to retire the workspace.

## Grace period
After the expiry date there is a grace period of 10 days. The owner can still ask for an extension, which needs approval.

## After the grace period
Access removal becomes due and the prototype is proposed for cleanup: take a snapshot, remove access for the members, then retire the workspace after the retention period. If the prototype proved its value, the owner can transition it to a formal delivery path instead.

## Nothing is deleted automatically
The agent only proposes cleanup actions. A person approves each action, and the audit log records the decision.

## Inactive members
Members inactive for more than 30 days are listed in the lifecycle report, with a proposal to remove their access. They can be re-added on request.
