# Thawkit — Product Overview

> **Purpose of this document:** Product context for an AI development agent building Thawkit. It describes what the product is, how funnels are structured, how scoring works, and how the result page personalizes content. Open questions and inconsistencies that need a product decision are listed in [Appendix A](#appendix-a--points-to-confirm).

---

## Table of contents

- [Glossary](#glossary)
- **Part 1 — Product and funnel structure**
  - [1. What Thawkit is](#1-what-thawkit-is)
  - [2. Funnel structure](#2-funnel-structure)
  - [3. Lead forms (tracked across the whole funnel)](#3-lead-forms-tracked-across-the-whole-funnel)
  - [4. Questions and the quiz page](#4-questions-and-the-quiz-page)
  - [5. Funnel completion and the result page](#5-funnel-completion-and-the-result-page)
- **Part 2 — Scoring engine**
  - [6. Scoring overview](#6-scoring-overview)
  - [7. Score tiers](#7-score-tiers)
  - [8. Assigning points to answers](#8-assigning-points-to-answers)
  - [9. Scoring by question type](#9-scoring-by-question-type)
  - [10. Positive, zero, and negative points](#10-positive-zero-and-negative-points)
  - [11. Overall score calculation](#11-overall-score-calculation)
  - [12. Categories and category scores](#12-categories-and-category-scores)
  - [13. Categories as outcomes (type / personality quizzes)](#13-categories-as-outcomes-type--personality-quizzes)
  - [14. Hidden and excluded categories](#14-hidden-and-excluded-categories)
  - [15. Complete scoring example](#15-complete-scoring-example)
  - [16. Scoring design cautions](#16-scoring-design-cautions)
  - [17. Testing the scoring](#17-testing-the-scoring)
  - [18. Scoring summary](#18-scoring-summary)
- **Part 3 — Result-page logic and personalization**
  - [19. Overview: logic layers](#19-overview-logic-layers)
  - [20. Result-page flow](#20-result-page-flow)
  - [21. Result-page building blocks](#21-result-page-building-blocks)
  - [22. Static vs. dynamic sections](#22-static-vs-dynamic-sections)
  - [23. Dynamic Content based on score tiers](#23-dynamic-content-based-on-score-tiers)
  - [24. Dynamic category content](#24-dynamic-category-content)
  - [25. Highest- and lowest-category logic](#25-highest--and-lowest-category-logic)
  - [26. Answer Insights](#26-answer-insights)
  - [27. Smart Sections (AI-powered personalization) and AI data handling](#27-smart-sections-ai-powered-personalization-and-ai-data-handling)
  - [28. Audience-based personalization](#28-audience-based-personalization)
  - [29. End Logic: routing to different result pages or URLs](#29-end-logic-routing-to-different-result-pages-or-urls)
  - [30. Logic Jumps: personalizing the questions](#30-logic-jumps-personalizing-the-questions)
  - [31. How the layers work together](#31-how-the-layers-work-together)
  - [32. One page with dynamic sections vs. multiple pages](#32-one-page-with-dynamic-sections-vs-multiple-pages)
  - [33. Practical design patterns](#33-practical-design-patterns)
  - [34. Testing result-page logic](#34-testing-result-page-logic)
  - [35. Common mistakes](#35-common-mistakes)
  - [36. Mental model: the seven layers](#36-mental-model-the-seven-layers)
- [Appendix A — Points to confirm](#appendix-a--points-to-confirm)

---

## Glossary

| Term | Meaning |
|---|---|
| **Funnel / campaign / flow** | An ordered sequence of pages a visitor moves through (landing → regular/quiz pages → result page). Funnels can be used for campaigns, audits, scorecards, assessments and quizzes. |
| **Scorecard / assessment** | A funnel that uses scored questions. Used interchangeably with "funnel" in the scoring and result-page parts of this document. |
| **Visitor / respondent / lead** | The person going through the funnel. |
| **Section** | A building block of a page (e.g. a hero, a form, a question block, a score display). |
| **Question** | A quiz item with answer options. Can be scored or unscored. |
| **Category** | A grouping used to produce a separate sub-score (e.g. Marketing, Sales) or to represent an outcome type (e.g. "Builder"). |
| **Score tier** | A named percentage range (e.g. Low 0–39%) used to label overall and category scores and to drive dynamic content. |
| **Dynamic Content** | Section content that varies by score tier (overall or category). |
| **Answer Insight** | Content shown based on the specific answer a respondent selected. |
| **Smart Section** | An AI-written, personalized result-page section. |
| **Audience** | A rule-based segment of respondents used for section visibility, routing and lead filtering. |
| **Logic Jump** | Rule that decides which question/page appears next. |
| **End Logic** | Rule that decides which result page or external URL a respondent is sent to after completion. |

---

# Part 1 — Product and funnel structure

## 1. What Thawkit is

Thawkit helps **marketing teams and service providers** build campaigns, funnel flows, audits and scorecards that **improve conversions and collect leads**.

**Key differentiator:** Thawkit specializes in funnel flows whose pages contain **dynamic content that personalizes the experience for each visitor**. Conventional builders (e.g. Webflow) mostly produce static pages.

## 2. Funnel structure

### 2.1 Page types and routes

A funnel is made up of **four** page types:

| Page type | Purpose | Route |
|---|---|---|
| **Landing page** | The first page visitors land on when they open the funnel. | `.` (funnel root) |
| **Regular (normal) page** | General content page. | `{{pageid or slug}}` |
| **Quiz page** | Page dedicated to questions (see [§4](#4-questions-and-the-quiz-page)). | `{{pageid or slug}}` |
| **Result page** | Personalized page shown after the funnel is completed. | `result/{{pageid or slug}}` |

### 2.2 Page order and navigation

- Pages have a default order, **except the result page**, which sits outside the ordered sequence.
- The **landing page is always first** and its position cannot be changed.
- The pages between the landing page and the result page **can be reordered**.
- **By default, every CTA on a page — buttons and form submissions alike — takes the visitor to the next page.** This default destination can be changed per CTA.

### 2.3 Funnel-level features

Each funnel supports:

- **Forms** — collect contact details (see [§3](#3-lead-forms-tracked-across-the-whole-funnel)).
- **Quiz / questions** — see [§4](#4-questions-and-the-quiz-page).
- **Quiz categories** — used to group and score questions.
- **Score tiers** — used to drive the dynamic content on the result page.

## 3. Lead forms (tracked across the whole funnel)

Pages can contain contact forms that collect details such as email, name, etc.

- Form data is **tracked across the entire funnel**: there is **only one form submission per funnel visit**, even though **different form UIs may appear on different pages**.
- Details already collected on earlier pages are **automatically carried forward** and pre-applied to later forms, so the visitor never re-enters them.
- If a later form marks a field as **required** and the visitor skipped it earlier, they **must fill it in** before they can proceed.

**Example**

1. A landing-page section has a form collecting **email only**.
2. A later regular page has a form collecting **name only**.
3. The last page (a regular page) has a **compulsory** form collecting **name and email**.

If the visitor entered their email on page 1 and their name on page 2, then on the last page both values are already applied, and the visitor proceeds straight to the next step (the result page) without retyping anything. If they skipped either field earlier, they must fill it in on the last page to proceed.

## 4. Questions and the quiz page

- A question block can display **a single question** or **multiple questions in a slider**.
- Questions can be added in **two places**:
  1. **In page sections** on regular pages (and other pages).
  2. **On the quiz page.**
- The **quiz page** is specifically for questions. It contains a single section that holds the custom quiz element. Per the original description, other sections can also be added to this page (see [Appendix A](#appendix-a--points-to-confirm), item 2).

## 5. Funnel completion and the result page

### 5.1 What happens when the flow is completed

When the visitor completes the funnel flow, **before** they reach the result page:

1. The **form data and quiz answers are submitted**.
2. The **scoring logic** is applied. Questions are scored **overall** and/or **by the categories they are assigned to**.
3. The **overall score** and **each category score** are assigned a **score tier** based on how they scored (see [Part 2](#part-2--scoring-engine)).
4. The visitor is **redirected to a result page** — by default, the **first** result page.

### 5.2 Dynamic data available on the result page

The result page is where personalization happens; its content is highly dynamic. The following data must be available for **dynamic placement in result-page content sections**:

- **Collected visitor form details** — e.g. name, email, etc.
- **Every question:** its title, the answer given, and the score assigned to that answer.
- **Overall score** and its **score tier**.
- **Each category:** its title, its score, and the tier it falls into.

Parts 2 and 3 below explain the quiz, categories, score tiers and result-page logic in detail.

---

# Part 2 — Scoring engine

## 6. Scoring overview

Thawkit uses a **points-based scoring model**. The funnel creator defines the scoring rules in advance, and Thawkit applies them to each respondent's answers.

```
Answer selected → points assigned → category totals calculated → overall percentage calculated → score tier selected → personalized result content displayed
```

## 7. Score tiers

Score tiers act like **score pools**. Every funnel starts with **three default tiers**:

| # | Tier | From | To |
|---|---|---|---|
| 1 | Low | 0 | 39 |
| 2 | Medium | 40 | 79 |
| 3 | High | 80 | 100 |

**Customization rules**

- Users can customize tiers further, for example by splitting them into smaller groups or creating **more than three tiers**.
- **Fixed constraints:** the first tier's `from` value can never be below **0**, and the last tier's `to` value can never exceed **100**.
- Tiers can be **renamed** to suit the assessment, e.g.:
  - Beginner / Developing / Advanced
  - At Risk / Stable / Ready
  - Foundation / Growth / Optimized
  - Low Readiness / Moderate Readiness / High Readiness
  - Bronze / Silver / Gold
- Percentage boundaries can be changed. Example five-tier setup:

| Percentage range | Tier |
|---|---|
| 0–24% | Critical gaps |
| 25–49% | Early stage |
| 50–74% | Developing |
| 75–89% | Strong |
| 90–100% | Advanced |

**How tiers are applied:** after Thawkit calculates an overall or category percentage, it compares that percentage with the configured tiers. For example, a respondent at **60%** falls into the **Medium** tier under the default setup.

> **Important:** A tier does **not** create the score. It only **labels** the score once the points-to-percentage calculation is complete.

How tiers drive personalized content is covered in [§23](#23-dynamic-content-based-on-score-tiers).

## 8. Assigning points to answers

For each question, the creator opens the **Answers settings**, **enables scoring**, and assigns a **numeric value to each possible answer**.

| Question | Answer | Points |
|---|---|---|
| How consistently do you follow up with leads? | Never | 0 |
| | Sometimes | 1 |
| | Usually | 2 |
| | Always | 3 |

If a respondent selects **Usually**, Thawkit adds **2 points** to their score.

- Thawkit does **not** decide values automatically (e.g. it doesn't assume "Always" is worth 3). **The scorecard creator defines all values.**
- Creators can use a simple scale (0–1–2–3), a broader scale (e.g. 0–5), or give more important questions higher maximum values.

## 9. Scoring by question type

### 9.1 Single-choice (multiple-choice) questions

The respondent selects one answer and receives the points attached to it. Only the selected answer contributes.

```
"How mature is your sales process?"
Basic       = 1 point
Developing  = 2 points
Established = 3 points
Advanced    = 4 points
```

### 9.2 Checkbox / multi-select questions

Respondents can select multiple answers. Thawkit **adds the points for every selected answer**.

```
Which systems do you currently use?
CRM              = 2 points
Email automation = 2 points
Analytics        = 1 point
Lead scoring     = 3 points
```

Selecting CRM, Analytics and Lead Scoring contributes `2 + 1 + 3 = 6 points`.

> **Design note:** Multi-select questions need careful design. If respondents can select many answers, the question may contribute far more than a single-choice question and unintentionally dominate the overall result.

### 9.3 Slider / linear-scale questions

The selected position generally **becomes the score** for that question.

```
Slider range: 1 to 10
Selected value: 7
Points awarded: 7
```

A 1–5 slider has a maximum contribution of 5 points, so **the slider's range also determines its weight** relative to other questions.

### 9.4 Open-text questions

Used for qualitative information (context, explanations, customer feedback). They **do not contribute automatically** to the numeric score and do not ordinarily affect the overall or category score.

### 9.5 Unscored / informational questions

Any question can be left **unscored**. It still collects information but contributes no points. Useful for:

- Name
- Company
- Email address
- Industry
- Free-text explanation
- Demographic information
- "Tell us more" prompts

## 10. Positive, zero, and negative points

A low-quality answer can receive **zero** points while a desirable answer receives more:

```
"I have a documented lead-follow-up process."
No     = 0 points
Partly = 1 point
Yes    = 3 points
```

Thawkit also supports **negative values** for many question types, for answers that should actively reduce the score:

```
"How often do you lose track of sales opportunities?"
Never      =  2 points
Sometimes  =  1 point
Frequently =  0 points
Constantly = -1 point
```

> **Caution:** Negative values need testing because they can produce unexpected totals or percentages. A simpler approach is often to phrase the question positively and give higher scores to better answers:

```
"How consistently do you track sales opportunities?"
Not at all consistent = 0
Somewhat consistent   = 1
Very consistent       = 2
Extremely consistent  = 3
```

## 11. Overall score calculation

When the respondent completes the scorecard, Thawkit adds the points earned from all relevant scored questions.

```
Overall percentage = Points earned ÷ Maximum possible points × 100
```

**Example** — five questions:

| Question | Maximum points | Respondent earned |
|---|---|---|
| Q1 | 3 | 2 |
| Q2 | 3 | 3 |
| Q3 | 4 | 2 |
| Q4 | 5 | 4 |
| Q5 | 5 | 1 |
| **Total** | **20** | **12** |

```
Total earned: 2 + 3 + 2 + 4 + 1 = 12 points
Percentage:   12 ÷ 20 × 100 = 60%
```

Depending on the result-page display settings, Thawkit can display this as:

- **12 out of 20**
- **60%**
- A **simplified score**, e.g. **6 out of 10**

The **denominator** is based on the points that could be earned from the **relevant scored questions** — i.e. earned points are compared with the total possible points for the scorecard (or for the category, when calculating category scores).

## 12. Categories and category scores

### 12.1 Categories create separate sub-scores

Categories divide questions into meaningful areas. A business-readiness scorecard might use: **Marketing, Sales, Operations, Leadership**.

Each answer can be assigned to **one or more categories**, with points specified **per category**.

| Question | Category | Maximum points |
|---|---|---|
| Do you have a documented marketing plan? | Marketing | 3 |
| Do you track campaign performance? | Marketing | 3 |
| Do you have a defined sales process? | Sales | 4 |
| Do you review pipeline performance? | Sales | 4 |

A respondent may receive:

```
Marketing: 5 earned out of 6 possible = 83.3%
Sales:     6 earned out of 8 possible = 75%
```

```
Category percentage = Points earned in that category ÷ Maximum possible points in that category × 100
```

This lets a respondent have a high Marketing score and a lower Sales score, instead of receiving only one blended result.

### 12.2 One question can contribute to multiple categories

A question or answer can feed **more than one category**. For example, *"Do you have a CRM connected to your lead-generation process?"* could contribute to **Sales**, **Operations** and **Technology**.

This is useful when one answer genuinely measures several dimensions, but it creates a **weighting issue**: the same answer may influence several category results and potentially affect the overall score more than expected. Overlapping categories should be used deliberately; otherwise a question becomes more important simply because it is assigned to more categories.

### 12.3 Category weighting is controlled by point structure

Thawkit does not necessarily require a separate category-weight percentage. Weighting is influenced by the **maximum possible points** assigned to questions in each category.

```
Marketing: 5 questions × 3 points = 15 possible points
Sales:     5 questions × 1 point  =  5 possible points
```

If both categories feed one overall score, Marketing has three times as many possible points and therefore much more influence on the total. If they should have equal influence, give them comparable maximum point totals, or calculate separate category percentages and interpret each category separately.

The key design question is whether the scorecard should measure:

1. **A total accumulated capability score**, or
2. **A balanced profile across several dimensions.**

These are different scoring designs.

## 13. Categories as outcomes (type / personality quizzes)

Categories can represent **distinct outcomes** rather than only separate percentage scores. In a personality-style assessment:

```
Category A = Strategist
Category B = Builder
Category C = Connector
Category D = Operator
```

Each answer assigns points to one or more personality categories. At the end, Thawkit compares category totals and identifies the **highest-scoring category**.

```
Strategist = 12
Builder    = 18
Connector  =  9
Operator   = 14

Primary result: Builder
```

Thawkit supports all three approaches:

- **Readiness scorecard** — measures how high or low someone scores.
- **Personality / type quiz** — identifies which category scores highest.
- **Multi-dimensional assessment** — displays several category scores at once.

## 14. Hidden and excluded categories

Some information is useful for **segmentation** but should not be shown to the respondent as a visible score, e.g.:

- Customer type
- Industry
- Company size
- Buying timeframe
- Existing software
- Internal sales classification

Thawkit supports two different behaviours:

- A **hidden-category option** that excludes the category from visible results **and** from overall/category scoring.
- Alternatively, a category's **result section can be hidden visually while still influencing the score**, depending on configuration.

| Type | Contributes to scoring? | Shown to respondent? |
|---|---|---|
| **Excluded category** | No | No |
| **Hidden result section** | May still contribute | No |
| **Visible category** | Yes | Yes |

> **Caution:** "Hidden from the result page" does not necessarily mean "excluded from the calculation." Test the configuration carefully.

## 15. Complete scoring example

A **"Marketing Readiness"** scorecard with three categories: **Strategy, Execution, Measurement**.

| Question | Category | Selected answer | Points |
|---|---|---|---|
| Do you have a documented marketing strategy? | Strategy | Partly | 1 |
| Is your offer clearly defined? | Strategy | Yes | 3 |
| Do you run campaigns consistently? | Execution | Usually | 2 |
| Do you have a documented follow-up process? | Execution | No | 0 |
| Do you track conversion rates? | Measurement | Yes | 3 |
| Do you review campaign performance monthly? | Measurement | Sometimes | 1 |

Category maximums: Strategy 6, Execution 6, Measurement 6.

```
Strategy:    1 + 3 = 4 points → 4/6 = 66.7%
Execution:   2 + 0 = 2 points → 2/6 = 33.3%
Measurement: 3 + 1 = 4 points → 4/6 = 66.7%

Total earned:   4 + 2 + 4 = 10 points
Total possible: 6 + 6 + 6 = 18 points
Overall:        10 ÷ 18 × 100 = 55.6%
```

With default tiers (0–39% Low, 40–79% Medium, 80–100% High):

```
Overall tier: Medium

Strategy:    Medium
Execution:   Low
Measurement: Medium
```

A dynamic recommendation might be:

> *Your overall readiness is developing, but Execution is your largest gap. Focus first on campaign consistency and lead follow-up before investing in more advanced measurement tools.*

That is the strategic value of combining overall score, category scores, score tiers and dynamic content.

## 16. Scoring design cautions

- **Unequal category sizes** — If one category has 12 questions and another has 3, the larger category may dominate the overall score unless points are deliberately balanced.
- **Unequal point ranges** — A question worth 10 points can outweigh several 1-point questions. This may be intentional, but the reason should be documented.
- **Multi-select inflation** — Checkbox questions can generate many points because every selected option may count. Set selection limits or keep answer weights modest when necessary.
- **Negative scores** — Can create unexpectedly low totals or confusing percentages. Test the lowest and highest possible combinations.
- **Poor tier boundaries** — If almost everyone falls into "Low", the problem may be the scoring design rather than the respondents. Possible causes:
  - The maximum possible score is too high.
  - Some questions are unintentionally unscored.
  - A category is overweighted.
  - Tier boundaries are poorly calibrated.
  - Some questions are relevant only to certain respondents.
- **Conditional questions** — If the scorecard uses logic jumps or conditional questions, test different paths and verify how skipped or conditionally unavailable questions affect the relevant score denominator in the live configuration.

## 17. Testing the scoring

Test in **Draft Mode** with several scenarios:

1. Lowest possible answers
2. Typical or moderate answers
3. Highest possible answers
4. Different category combinations
5. Multi-select combinations
6. Conditional paths
7. Negative-score cases, if used

## 18. Scoring summary

Thawkit's scoring system is a **configurable weighted scoring engine**:

1. The creator assigns points to answers.
2. Respondents select answers.
3. Thawkit adds the selected points.
4. It calculates an overall score and, where configured, category scores.
5. It converts those scores into percentages.
6. It maps the percentages to named tiers.
7. It displays result content and calls to action based on the tier or category outcome.

The most important strategic choice is the **underlying scoring design**: which questions matter, how much each should matter, whether categories should be balanced, and what action each score should trigger.

---

# Part 3 — Result-page logic and personalization

## 19. Overview: logic layers

The result page is the **personalized destination shown after a respondent completes a scorecard**. It can display the overall score, category scores, highest or lowest category, tailored advice, dynamic media, calls to action, PDFs — or send the respondent to a completely different result page.

The result experience combines several logic layers:

```
Question answers
      ↓
Scoring and category calculations
      ↓
Score tiers, category outcomes, audiences, and answer conditions
      ↓
Result-page sections, personalized content, or redirects
```

**Key distinction:** question logic controls **what the respondent is asked**; result-page logic controls **what the respondent sees after completing**.

| Logic | Responsibility |
|---|---|
| **Logic Jumps** | Decide which question appears next. |
| **Scoring Logic** | Calculates overall and category scores. |
| **Result-Page Logic** | Selects content, sections, pages or destinations after completion. |

## 20. Result-page flow

1. The respondent answers the scorecard questions.
2. Thawkit records the selected answers.
3. Thawkit adds the configured answer points.
4. Thawkit calculates the overall score and any category scores.
5. Scores are converted into percentages or displayed as raw points.
6. Thawkit identifies score tiers (e.g. Low, Medium, High).
7. It evaluates category outcomes, answer conditions and audience conditions.
8. It displays the relevant result-page sections.
9. It may redirect the respondent to a different result page or an external URL.
10. It presents a relevant next step — e.g. a guide, video, booking page, product offer or consultation.

If **no special routing or page logic** is configured, every respondent sees the scorecard's **default result page**.

## 21. Result-page building blocks

### 21.1 Sections

A result page is made of **sections**, each serving a different purpose. Common sections:

- Overall score
- Category scores
- Highest-scoring category
- Lowest-scoring category
- Individual category sections
- Dynamic text
- Answer-specific insights
- Images and videos
- Recommendations
- Calls to action
- Contact or company information
- PDF-related content
- Smart Sections that appear only under certain conditions

### 21.2 Builders

- A **manual result-page builder** lets users add, arrange, edit and style sections.
- An **AI results-page builder** is also offered.
- A page created with one builder **cannot later be switched** to the other builder.

### 21.3 Default result page

Every scorecard has a **default result page** — the page normally shown immediately after completion. It suits cases where most respondents should receive the **same basic structure**, with personalized scores and content inside it. For example, everyone might see:

1. A headline
2. Their overall score
3. Their category scores
4. One personalized recommendation
5. A booking button

The text, recommendation and call to action can change depending on the respondent's result.

### 21.4 Additional result pages

Users can create **multiple result pages** for the same scorecard.

- A non-default result page is **not shown automatically** — only when selected through logic, linked directly, or used in a redirect workflow.
- A personalized non-default result-page URL includes a **respondent-specific result key**, which ensures the page shows **that respondent's** scores and answers rather than a generic result.

```
https://example.Thawkit.com/results/{result_key}/detailed-results
```

This enables separate page experiences such as:

- Beginner result page
- Advanced result page
- Agency result page
- Enterprise result page
- Marketing-focused result page
- Sales-focused result page
- High-readiness consultation page

## 22. Static vs. dynamic sections

- A **static section** shows the same content to everyone, e.g. *"Thank you for completing the assessment. Below you will find your results."*
- A **dynamic section** changes according to the respondent's score, category, answers, audience or outcome, e.g.:
  - A low scorer sees a beginner guide.
  - A medium scorer sees optimization advice.
  - A high scorer sees an advanced implementation offer.

A result page can contain both. Mixing them is usually better than making every part dynamic, because the respondent still needs a **consistent structure and clear navigation**.

## 23. Dynamic Content based on score tiers

This is the simplest form of result-page personalization. A score tier is a label assigned to a percentage range ([§7](#7-score-tiers)). After calculating the score, Thawkit checks which range contains the percentage; **that tier controls which version of the dynamic content appears**. This lets one scorecard route different people toward different next steps **without a separate scorecard for every audience**.

### 23.1 Examples

**Short messages per tier**

```
Low tier:
"You have several foundational gaps. Start with our basic implementation guide or book an introductory consultation."

Medium tier:
"You have a functioning foundation, but several improvement areas remain. Review these optimization recommendations."

High tier:
"You have a mature setup. Explore our advanced strategy or premium implementation service."
```

**Full section variant — overall readiness score**

A respondent scoring **60% → Medium tier** could see:

```
Medium-tier headline:
"You have a working foundation, but several improvements could increase your performance."

Medium-tier recommendation:
"Review the three optimization actions below."

Medium-tier CTA:
"Download the improvement checklist."
```

A respondent scoring **85% → High tier** would see a different version:

```
High-tier headline:
"Your system is already mature."

High-tier recommendation:
"Focus on scale, automation, and advanced experimentation."

High-tier CTA:
"Book an advanced strategy review."
```

### 23.2 What can vary by tier

Dynamic Content can create different **text, media and calls to action for each tier**, based on the **overall score tier or a category-level score tier**. A tier-based dynamic section can change:

- Headline
- Explanatory text / text
- Advice
- Recommendations
- Images
- Videos
- Resource links / downloadable resources
- Button text
- Button destination
- Calls to action
- Offer type
- Recommended next step
- Result-page sections
- PDF content

### 23.3 Enabling tier-based content (editor workflow)

1. Open the **Results Page editor**.
2. Add a section or select an existing one.
3. Enable **Dynamic Content**.
4. Select each score tier from the editor's **tier selector**.
5. Write the content for Low, Medium, High, or any additional tiers.
6. Preview the page using test responses from each range.

Thawkit can **copy existing content into the tier variations**, so the user edits each version rather than starting from an empty section.

## 24. Dynamic category content

The result page can be personalized using **category scores** as well as the overall score.

Business assessment with categories Strategy, Marketing, Sales, Operations:

```
Overall score: 62% → Medium
Strategy:      80% → High
Marketing:     65% → Medium
Sales:         35% → Low
Operations:    70% → Medium
```

A category result section can show advice specific to each category:

```
Strategy — High:
"Your strategic foundation is strong. Focus on execution consistency."

Sales — Low:
"Your sales process is the largest gap. Start by documenting lead follow-up and qualification."
```

> **Important:** **Each category section has its own Dynamic Content setting.** Turning on Dynamic Content for the overall score does **not** make category sections dynamic. Each category box must be configured separately if it should display different messages.

### Individual Category sections

The **Individual Category** section lets users create content for specific categories, editing each separately with category-specific advice:

```
Marketing category:
"Your lead-generation foundation is developing."

Sales category:
"Your conversion process needs more structure."

Operations category:
"Your delivery process is ready for standardization."
```

Useful when each category represents a different business function or skill area.

## 25. Highest- and lowest-category logic

Thawkit provides **Highest Category** and **Lowest Category** sections that **automatically show the relevant category**.

### Highest category

Useful for personality or strength-based assessments. Example categories: Strategist, Builder, Connector, Operator.

```
Strategist = 14
Builder    = 21
Connector  = 16
Operator   = 11

Result page displays: "Your strongest profile is: Builder"
```

The page can then show Builder-specific text, imagery, recommendations and a CTA.

### Lowest category

Useful for identifying the respondent's **largest gap**.

```
Strategy   = 72%
Marketing  = 64%
Sales      = 31%
Operations = 58%
```

The result page could state:

> *Sales is currently your biggest opportunity. Start by improving qualification and follow-up consistency.*

## 26. Answer Insights

Answer Insights personalize feedback at the **individual-question level**.

| Personalization type | Example |
|---|---|
| Score tier | "You scored Medium overall." |
| Category score | "Your Sales score is Low." |
| **Answer Insight** | "You said you have no marketing budget, so here is a low-cost acquisition recommendation." |

**Example**

Question: *What is currently limiting your growth?*
Answer options: Lack of time · Lack of leads · Lack of sales capacity · Lack of budget

```
If answer = Lack of budget:
"Start with low-cost referral, partnership, and content channels before increasing paid acquisition."

If answer = Lack of time:
"Prioritize one repeatable acquisition workflow and automate the follow-up steps."

If answer = Lack of leads:
"Review your offer, traffic source, and lead-capture experience before expanding spend."
```

Answer Insights are useful when an answer deserves its own advice **even if it has little or no effect on the numeric score**. Two respondents may get the same overall score but need different recommendations because their underlying answers differ.

## 27. Smart Sections (AI-powered personalization) and AI data handling

### 27.1 What Smart Sections are

Smart Sections **show or hide content based on conditions** such as the respondent's score or answers, and **use AI models to write each personalized section**.

### 27.2 Data handling rules

- The respondent's **answers and scores are sent to the AI provider** so the AI can write the section.
- **Email addresses, phone numbers and other lead-form details are NOT sent.**
- **Free-text answers are sent as written.** Sensitive information should therefore not be requested in free-text questions unless the data-handling implications are acceptable.
- Thawkit's commercial AI providers have **model training switched off** and are **contractually prohibited from training on the data**.
- The platform's **privacy policy should be reviewed alongside the scorecard design** for any regulated or sensitive use case.

This creates two practical design requirements:

1. Keep sensitive data out of free-text questions unless the data policy and use case justify collecting it.
2. Design prompts and result templates so AI-generated advice stays **grounded in the scorecard data**.

### 27.3 Example

The scorecard asks:

1. What is your main growth challenge?
2. What have you already tried?
3. What result are you aiming for?
4. What is your overall readiness score?

A Smart Section could produce:

```
"You have a strong foundation and have already tested several acquisition channels. Your main constraint is follow-up capacity, so your next priority should be automating lead routing and response speed rather than adding more traffic."
```

Another respondent could receive:

```
"You are still building the foundation for consistent acquisition. Start with a clearly defined offer and one repeatable lead source before investing in advanced automation."
```

The two respondents may have similar overall scores but receive different explanations because their answers describe different circumstances.

### 27.4 What Smart Sections are good for

- Summarizing several answers in plain language
- Explaining what the score means in context
- Identifying the most relevant next action
- Turning multiple data points into a short diagnosis
- Creating a more conversational result experience
- Reducing the need to manually write every possible combination of feedback

### 27.5 Guardrails

An AI section should not make unsupported claims, diagnose sensitive conditions, or recommend high-impact actions without clear constraints. For better reliability:

- Use structured questions where possible.
- Keep free-text prompts focused.
- Instruct the AI to refer only to available answers and scores.
- Give it a defined output length and tone.
- Test edge cases and contradictory answers.
- Keep a human-authored fallback section.
- Avoid collecting sensitive personal information in free text.

## 28. Audience-based personalization

Audiences are another personalization layer, available on the **Business plan and above**.

### 28.1 Audience rules

Audiences segment respondents using rules based on:

- Lead-form answers
- Scorecard answers
- Categories
- Total scores
- Score percentages
- Score tiers
- Highest or lowest category

**Supported operators:** `Is`, `Is not`, `Is greater than or equal to`, `Is less than or equal to`, `Same as`. Conditions can be combined with **AND** and **OR** logic.

```
Audience: "UK high-readiness consultants"
Location = United Kingdom
AND Overall score tier = High
AND Highest category = Sales
```

```
Audience: "Early-stage founders needing foundational support"
Business stage = Early stage
AND Overall score <= 40%
```

### 28.2 Audience-based result-page content

After creating an audience, add or edit a result-page section and choose **Audience-based visibility** in the section controls. The section is displayed **only to respondents who meet the audience conditions**; respondents outside the audience don't see it.

```
Audience: High-readiness agency owners

Visible section:
"Your results suggest that you are ready for a multi-client optimization system. Book an agency implementation review."
```

### 28.3 Combining audiences with score tiers

```
Overall tier = Medium
AND Needs 1:1 help = Yes
```

The result page can then show:

> *Your assessment indicates that you have a workable foundation, but your current situation would benefit from guided implementation. Book a 1:1 planning call.*

Another Medium-tier respondent who answered **"No"** to needing 1:1 help could instead see a self-serve course or checklist.

### 28.4 Audience priority and other uses

- If a respondent belongs to **multiple audiences**, Thawkit supports **audience priority ordering** for routing scenarios. Where priority is required, the **highest-priority audience is evaluated first**. Audience rules should be planned so they don't overlap accidentally.
- Audiences can also be used for **lead filtering**, not only result-page display.
- There is an option to **update previous responses**, so existing leads are assigned to an audience if they meet newly created conditions.

## 29. End Logic: routing to different result pages or URLs

End Logic determines **where a respondent goes after completing the scorecard**. It can redirect based on:

- Overall score tier
- Highest-scoring category
- Lowest-scoring category
- Audience membership
- Other configured outcome logic

If no End Logic is applied, the respondent goes to the **default result page**.

**Redirect by score tier**

```
Low tier    → Beginner resources result page
Medium tier → Optimization recommendations result page
High tier   → Advanced consultation result page
```

**Redirect by highest category**

```
Highest category = Marketing  → Marketing results page
Highest category = Sales      → Sales results page
Highest category = Operations → Operations results page
```

**Redirect by audience**

```
Audience = Enterprise prospects → Enterprise consultation page
Audience = Solo consultants     → Self-serve offer page
```

If a respondent belongs to more than one audience, **audience priority** determines which route wins.

### External redirects

End Logic can also send the respondent to an **external URL** instead of a Thawkit result page, e.g.:

- A calendar booking page
- A product checkout page
- A course enrollment page
- A sales representative's booking link
- A resource library
- A partner-specific landing page

Use external redirects carefully: if the respondent needs to see their score, category breakdown or personalized explanation, show those results **before** sending them away, or provide a **link back to their result page**.

### Relationship between Jump Logic and End Logic

**End Logic applies only if Jump Logic has not already redirected the respondent.** This matters when a question branch sends someone directly to a result page before the normal end of the scorecard.

## 30. Logic Jumps: personalizing the questions

Logic Jumps are not technically result-page logic, but they strongly affect personalization because they **determine which questions each respondent answers**.

```
Question 1: Which best describes you?
Founder            → Show founder-specific questions
Agency             → Show agency-specific questions
Marketing employee → Show in-house marketing questions
```

The respondent doesn't see irrelevant questions, so the resulting score and recommendations are more context-specific.

### Comparison of logic features

| Feature | Controls | Example |
|---|---|---|
| **Logic Jump** | What question appears next | Agency respondents see agency questions |
| **Dynamic Content** | Which content block appears | Low scorers see a starter guide |
| **Audience** | Which segment sees a section | UK leads see UK-specific content |
| **End Logic** | Which page or URL opens | High scorers go to a consultation page |

### Branching behaviour

- Logic Jumps work best with **single-select questions**, because each answer can point to a different path.
- **Checkbox branching is more complicated**: multiple answers may be selected, but a checkbox question can only follow **one jump path for the entire question**.

**Example of a personalized assessment path**

```
Question 1: What type of organization are you?

Solo consultant → Questions about offer clarity, lead generation, and sales calls
Agency          → Questions about client delivery, workspaces, and reporting
SaaS company    → Questions about trial conversion, activation, and pipeline
```

All three paths can merge into the **same result-page structure** while displaying different category scores, answer insights and audience-based offers.

## 31. How the layers work together

The most powerful result experiences combine several types of logic rather than relying on one rule.

**Example: business-readiness scorecard**

| Step | Layer | What happens |
|---|---|---|
| 1 | **Logic Jump** | Respondent identifies as an agency → Thawkit shows agency-related questions. |
| 2 | **Scoring** | Overall 68%, Operations 82%, Sales 55%, Reporting 40%. |
| 3 | **Score tiers** | Overall Medium, Operations High, Sales Medium, Reporting Low. |
| 4 | **Highest / lowest** | Highest: Operations. Lowest: Reporting. |
| 5 | **Audience rules** | Meets `Business type = Agency`, `Team size > 5`, `Overall score >= 60%` → assigned to **Growing agencies** audience. |
| 6 | **Dynamic content** | See below. |
| 7 | **End Logic** | Because they're in the Growing agencies audience, Thawkit sends them to an **agency-specific result page** instead of the general one. |

Step 6 — the page displays:

```
Overall section:
"You have a solid operating foundation, with room to improve reporting."

Lowest-category section:
"Reporting is your biggest gap. Start by standardizing client dashboards."

Audience section:
"Because you manage a growing team, review our multi-client reporting workflow."

CTA:
"Book an agency systems review."
```

This is a layered decision system:

```
Path → Scores → Tiers → Categories → Audience → Page sections → Redirect
```

## 32. One page with dynamic sections vs. multiple pages

Personalization doesn't always require a different page. There are two broad implementation patterns.

### 32.1 One page with dynamic sections

Use one default result page and show/hide sections based on conditions. Usually best when:

- Most respondents need the same structure.
- Only the advice, media or CTA changes.
- Easier maintenance is wanted.
- The number of audiences is large.

```
One shared page
+ overall score section
+ category sections
+ dynamic advice
+ audience-specific CTA
```

### 32.2 Multiple pages with End Logic

Use separate result pages when the **entire experience** should differ. Useful when:

- Different customer types need different page structures.
- Different offers or brands are involved.
- The sales process differs by segment.
- One group needs a booking page and another needs self-serve resources.
- Separate tracking or messaging by route is wanted.

```
Agency result page      → agency-specific explanation, proof, and booking CTA
Consultant result page  → solo-business recommendations and self-serve offer
Enterprise result page  → implementation, security, and sales-contact CTA
```

**Rule of thumb:** use **dynamic sections for content variation** and **separate result pages for a fundamentally different experience**.

## 33. Practical design patterns

| Pattern | Uses | Example |
|---|---|---|
| **A. Readiness assessment** | Overall score tiers · Category scores · Lowest-category section · Tier-specific resource CTA | `Low → beginner guide` · `Medium → optimization checklist` · `High → advanced consultation` |
| **B. Personality assessment** | Categories as personality types · Highest-category section · Type-specific copy and media · Type-specific offer or next step | `Highest category = Strategist → Strategist profile and strategy resource` |
| **C. Lead qualification** | Lead-form answers · Score tiers · Audience conditions · End Logic | `Budget = High AND Readiness = High → Sales consultation page` |
| **D. Gap analysis** | Separate categories for business areas · Lowest-category section · Category-specific recommendations · A CTA related to the weakest area | `Lowest category = Sales → Sales-process improvement plan` |
| **E. AI-assisted diagnosis** | Structured question answers · Overall and category scores · Smart Section · Human-authored supporting CTA | AI section: *"Based on your answers, your main constraint is follow-up speed."* CTA: *"Review the lead-response automation guide."* |

## 34. Testing result-page logic

A result page can look correct in the editor while behaving incorrectly for certain combinations. **Test each logic path in Draft Mode.** At minimum:

1. Lowest possible overall score
2. Highest possible overall score
3. A score at every tier boundary
4. Each category as the highest category
5. Each category as the lowest category
6. Each audience condition
7. Overlapping audiences
8. Each Logic Jump path
9. Multi-select responses
10. Questions skipped by conditional logic
11. External redirects
12. Multiple-result-page URLs
13. Smart Section outputs with short and long answers
14. Contradictory or unusual answers

**Tier-boundary example** — with tiers Low 0–39%, Medium 40–79%, High 80–100%, test respondents scoring exactly **39%, 40%, 79% and 80%** to confirm boundary behaviour matches the intended design.

**Branching example** — for a scorecard with three paths (A: Solo consultant, B: Agency, C: SaaS company), create a test response for each and confirm that:

- The correct questions appear.
- The intended questions are skipped.
- The score denominator behaves as expected.
- The right categories receive points.
- The correct dynamic content appears.
- End Logic sends the respondent to the intended destination.

## 35. Common mistakes

| Mistake | Why it's a problem / what to do |
|---|---|
| **Turning on Dynamic Content only for the overall score** | If category sections stay static, every respondent may see the same category advice even though their category percentages differ. Enable Dynamic Content for each category section that should change. |
| **Confusing a hidden section with an excluded category** | A category can be visually hidden while still influencing scoring, depending on configuration. Check whether it should be excluded from calculation or only hidden from the respondent. |
| **Using too many separate result pages** | Many result pages create maintenance work. Use dynamic sections when the structure is shared; reserve separate pages for genuinely different customer journeys. |
| **Ignoring audience overlap** | A respondent may match several audiences. Use clear conditions and priority order so the correct page or content wins. |
| **Using free text for sensitive data** | Smart Sections send free-text answers as written to the AI provider. Avoid asking for unnecessary sensitive information in free-text questions. |
| **Letting AI replace the core result explanation** | AI can produce a useful summary, but the core score, category labels and main recommendation should remain understandable and testable. Keep important commercial or safety-sensitive decisions tied to explicit rules. |
| **Forgetting that Logic Jumps affect scoring** | If a whole branch is skipped, some questions and categories may receive no points. Design the denominator and category interpretation around the actual paths respondents can take. |

## 36. Mental model: the seven layers

| # | Layer | Question it answers |
|---|---|---|
| 1 | **Question path** | Which questions does this person answer? |
| 2 | **Numeric scoring** | How many points do the selected answers contribute? |
| 3 | **Categories** | Which dimensions receive those points? |
| 4 | **Score tiers** | Which range does the percentage fall into? |
| 5 | **Outcomes** | Which category is highest or lowest? |
| 6 | **Audience rules** | Which segment does the respondent belong to? |
| 7 | **Presentation and routing** | Which sections, page, CTA or URL should they receive? |

The same respondent can receive personalization at several levels at once:

```
Agency question path
+ Medium overall score
+ Low Reporting category
+ Growing Agency audience
+ Agency-specific result page
+ Reporting-specific recommendation
+ Booking CTA
```

That is how Thawkit turns **one scorecard into many different result experiences** without requiring a separate quiz for every segment.

---

## Appendix A — Points to confirm

These come from the original description. They're listed here, not resolved in the body, so the development agent doesn't silently pick one interpretation.

1. **Number of page types.** The original says the funnel has "3 types of pages" but lists four (landing, regular, quiz, result). This document uses **four**.
2. **Other sections on the quiz page.** The original says the quiz page "contains a single section with the custom quiz element" and then says "In this page you can add any other section." Confirm whether other sections **can** or **cannot** be added to the quiz page.
3. **Result-page URL format.** Part 1 gives the result-page route as `result/{{pageid or slug}}`. Part 3 gives `https://example.Thawkit.com/results/{result_key}/detailed-results` (subdomain, plural `results`, respondent-specific `result_key`). Confirm the canonical route and how the result key fits into it.
4. **Denominator when questions are skipped.** §16, §34 and §35 say to "verify" how skipped or conditionally hidden questions affect the score denominator. For implementation, the rule needs to be defined (e.g. whether skipped questions are excluded from maximum possible points).
5. **Negative scores vs. tier bounds.** Negative points are supported (§10), but tiers are fixed to 0–100 (§7). Define what happens when a percentage falls below 0 (e.g. clamp to 0).
6. **Hidden-category behaviour.** §14 describes two behaviours: excluded from scoring, or hidden but still scored. Confirm whether these are two separate settings and what each is called in the UI.
7. **Features described as existing product behaviour.** Parts 2–3 describe some features as if they already exist (e.g. "Business plan and above" for Audiences, Draft Mode, the AI results-page builder and its no-switching rule, copying content into tier variations, and updating previous responses for audiences). Confirm which are in scope for the current build and which plans exist.
