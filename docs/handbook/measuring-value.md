# How we measure value

## Baseline first
Before comparing anything, record a baseline: how long a setup takes today and how many stale accesses and expired prototypes exist. Then compare the same numbers after the Exploration Engine is in use. No return on investment is claimed without that baseline.

## Value hypothesis
Shorter setup time, fewer stale accesses and fewer expired prototypes that are still running.

## The metrics
Requests per week by decision. Share of requests that needed a security review. Median time from intake to decision. Expired prototypes still active. Members inactive for more than 30 days who still have access. Blueprint coverage: the share of requests that match an approved pattern. Each metric shows its formula in the Ops metrics tab.

## Value model
The value model separates what is measured from what is assumed. Measured: where waiting requests sit (the bottleneck), the configured budget alert threshold of expired sandboxes that still show activity (a threshold, not measured spend or exposure) and the number of people with unused access (stale access, a risk reduction with no dollar figure). Modeled: reviewer time, from five assumptions to replace with your own baseline: requests per month, days to a sandbox today, manual review minutes, assisted review minutes and the reviewer cost per hour.

## Reviewer time and the verification tax
Hours saved per month equal requests per month times the minutes saved per request, divided by 60. Three scenarios are shown: conservative (assisted review takes 80 percent of the manual time), realistic (the assumption) and optimistic (20 percent). Humans still review every request: that review time is counted in every scenario and never hidden. This is the verification tax.

## Time to sandbox
The baseline days are an assumption. The measured median time from intake to decision comes from the audit log and covers intake to decision only. In the demo it is a person clicking, so measure four weeks before claiming anything.

## Cost of operation and net value
The reviewer-time card shows gross saving, the incremental cost of running this tool and the net, which is gross minus cost. Only extra costs count: the upkeep of the tool (blueprints, handbook, evals) and the model usage per request. The specialist's job exists either way, and a person approves in both the manual and the assisted path, so approver time cancels out and is not a cost. The net can be negative, and then the card says so, together with the volume above which the tool pays off. The first months are a J-curve: while two paths run in parallel, review is slower than manual. Every input is an assumption until you replace it with your own baseline.

## Risk as events
Risk is counted as events, not dollars: stale accesses detected, expired sandboxes detected, requests flagged for personal-data review and privilege-escalation requests rejected. They are detected and proposed. Nothing is removed by the prototype.
