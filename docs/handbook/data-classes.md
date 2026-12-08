# Data classes and security review

## The four data classes
Every request declares its data classes: public, internal, confidential or personal. The classes are self-declared by the requester, so the data owner or the sensitivity labels must confirm them before real data is loaded.

## What needs a security review
Personal data always needs a security review, in every blueprint. Confidential data needs a security review unless the blueprint allows it (only the digital-twin-lab allows confidential data). An external SaaS product always needs a security review. A duration above the blueprint maximum is an exception and also goes to security review.

## Evidence reference
A security approver must record an evidence reference before approving: a DPIA, a ticket or a data-owner confirmation. Without it the approval is refused.

## Use synthetic data first
Prefer synthetic or public data in a prototype. It avoids the security review and keeps the sandbox simple.
