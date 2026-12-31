<!-- Generated from src/data and src/sim/balance.js by `npm run effects`. Do not edit by hand. -->

# People

## Roles

| Role | Default work | Automated by |
|---|---|---|
| Engineer | maintenance | engineering 1, qa 0.5, ops 0.4 |
| Designer | idle | engineering 0.35 |
| Marketer | marketing | marketing 1 |
| Support | support | support 1 |
| Security | security | ops 0.6 |
| Sales | sales | sales 1 |

## Seniority

| Seniority | Salary a week | Output |
|---|---|---|
| junior | $900 | ×0.6 |
| mid | $1,600 | ×1 |
| senior | $2,600 | ×1.45 |

## Traits

| Trait | Effects | Era |
|---|---|---|
| Legacy Whisperer | present senior engineer: new Web 2.0 web-project work x1.08 instead of x1.2; earned after 3 contributed compatible launches, with a free trait slot | any |
| Craftsperson | polish ×1.3, meaning drain ×1.5, meaning recovery ×1.2 | any |
| Hype Machine | hype ×1.5 | any |
| Paranoid | oversight ×1.4, bug catching ×0.15 | agents |
| Mentor | mentoring ×1.6, meaning recovery ×1.2 | any |
| Night Owl | output ×1.1, energy drain ×1.2 | any |
| Vibe Coder | features ×1.3, reliability ×0.7, meaning drain ×0.5 | chatgbt |
| Burnout-prone | output ×1.15, energy drain ×1.5 | any |
| Loyal | chance of resigning ×0.4 | any |
| Job Hopper | chance of resigning ×1.8 | any |
| Tinkerer | novelty ×1.3, learning speed ×1.2 | any |
| Pragmatist | meaning drain ×0.6, reliability ×1.1 | any |
| Perfectionist | output ×0.85, reliability ×1.3, polish ×1.2 | any |
| Fast Learner | learning speed ×1.5 | any |
| Old Guard | reliability ×1.2, meaning drain ×1.3, bug catching ×0.1 | any |
| AI Enthusiast | meaning drain ×0.3, oversight ×1.2 | chatgbt |
| People Person | hype ×1.2, meaning recovery ×1.1 | any |
| Lone Wolf | output ×1.15, mentoring ×0.6 | any |
| Caffeinated | output ×1.1, energy drain ×1.1 | any |
| Visionary | novelty ×1.4 | any |
| Steady | energy drain ×0.7, chance of resigning ×0.7 | any |
| Cynic | meaning recovery ×0.7, reliability ×1.15 | any |
| Red Teamer | bug catching ×0.2, oversight ×1.2 | agents |
| Natural Mentor | mentoring ×1.3, meaning recovery ×1.1 | any |
| Percussive Maintenance | reliability ×1.05 | any |

## Training

| Training | Who | Cost each | Gains each | For everybody | Away |
|---|---|---|---|---|---|
| Shipping school | up to 4 people | $10,000 | Building +10 to +14, 10% product idea | - | 6 weeks |
| Design school | up to 4 people | $10,000 | Craft +10 to +14, 10% product idea | - | 6 weeks |
| Reliability camp | up to 4 people | $10,000 | Rigor +10 to +14, 10% product idea | - | 6 weeks |
| Idea lab | up to 4 people | $10,000 | Ideas +10 to +14, 10% product idea | - | 6 weeks |
| Masterclass | one person, from 10 people in the company | $30,000 | the 2 skills the role uses most +10 to +14, a breakthrough, 10% product idea | - | 10 weeks |
| Grand tour | up to 4 people, from 10 people in the company | $12,000 | the skill the role uses most +3 to +5, meaning +10 to +16 | brand +2, 50% product idea | 4 weeks |

- Trainings open at 5 people. Up to 3 are on offer, changing every 26 weeks, and one of them can be started. One in 3 people can go at once, and the same person again after 52 weeks.
- Everybody comes back together, with the XP they would have earned at work.
- A return is a breakthrough 8% of the time, at most once every 52 weeks in the company, and for certain by the 15th without one: a trait half the time, otherwise +8 on one skill. The breakthrough a training promises always comes.
- At most one product idea every 26 weeks in the company.
- A conference costs $8,000 and 1 week away, and gives meaning +7 to +13. It is for somebody under 50 meaning, once every 26 weeks.

| Learning at work | Share of everybody's work | A year of it |
|---|---|---|
| None | - | - |
| A little | 1.25% | +1 on the skill their job uses, XP +60 |
| Regular | 2.5% | +2 on the skill their job uses, XP +90 |
| A lot | 3.75% | +3 on the skill their job uses, XP +120 |

One setting for the whole company, which can change every 13 weeks.

## Career paths

| Path | Role | Effects |
|---|---|---|
| Architect | Engineer | tech debt paydown ×1.4, learning speed ×1.2 |
| Tech Lead | Engineer | mentoring ×1.4 |
| AI Wrangler | Engineer | oversight ×1.4, bug catching ×0.15, meaning from oversight ×1.35 |
| Staff Engineer | Engineer | novelty from hard problems ×1.4, features ×1.15 |
| UX Lead | Designer | polish ×1.3 |
| Brand Designer | Designer | brand a week ×0.03 |
| Growth Lead | Marketer | hype ×1.35 |
| Brand Lead | Marketer | brand gains ×1.4 |
| Support Lead | Support | support hours ×1.4, churn ×0.9 |
| Community Manager | Support | brand a week ×0.02, hype ×1.15 |
| Red Team Lead | Security | security posture ×8 |
| Incident Commander | Security | outage fixing ×1.4 |
| Enterprise AE | Sales | sales ×1.35 |
| Partnerships | Sales | customer acquisition ×1.15 |

## Energy and vacations

- A normal week at work costs 2.5 energy and gives 1.5 back. A week idle gives 5, and a week away 20.
- Output is full down to 70 energy, then falls evenly, by 30% at 0. At 15 energy someone burns out.
- Everyone takes 1 week of vacation a year, with at most 15% of the team away at once.
- An outage, Crunch Mode or a push (Founder hustle, Lockdown sprint, Rivalry, Heads down, Family expectations, Performance plan pressure) postpones a vacation by 4 weeks and costs 6 energy, at most 2 times in a row.
