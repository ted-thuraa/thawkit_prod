# Result Page Editor: What the User Can Do on the Editing Canvas

Scope: only interactions on the **editing canvas**. That covers the rendered result page and the controls that float on top of it (the viewing-as bar, element toolbar, version pill, merge-tag picker and personalize popover). The editor top bar, left rail and AI chat panel are out of scope.

Sources: the 30 screenshots (S1–S30) and follow-up clarifications. Element names match the companion spec, `result-page-editor-ui-ux-spec.md`, which holds the full visual detail. A UI flow is listed only where it is clear from the screenshots or the clarifications. Capabilities whose flow isn't known are left out.

Worked example used throughout: the scorecard has three score tiers, **Low 0–39**, **Medium 40–79** and **High 80–100**, and four categories: About you, Your current challenges, Your goals, Personalisation.

---

## 1. Preview the page as a score tier

**The user can:**
- see the whole page as a respondent in the Low, Medium or High tier would see it;
- switch between tiers instantly, with every score-driven part of the page updating together: score gauge, tier label, tier bar, and every personalised section's content version.

**UI flow:**
1. The **viewing-as bar** floats at the bottom-center of the canvas: "VIEWING AS" [● Low] [● Medium] [● High] {score}% [sliders button]. It stays in place while the page scrolls.
2. Click a tier chip, e.g. **Medium**. The chip fills with its tier color (red / orange / green) and the others return to outlined.
3. The score next to the chips changes to that tier's preset score: Low → 20%, Medium → 60%, High → 90%.
4. The canvas re-renders as that tier. For example, the score card shows "60% MEDIUM" and "You're Medium" with the Medium description, and every personalised section shows its Medium version (or the default content if it has no Medium version).

## 2. Simulate exact overall and category scores

**The user can:**
- set the overall score and each category score to any value from 0 to 100%;
- test tier boundaries (e.g. 39% vs 40%);
- test mixed outcomes, e.g. overall Low but one category Medium, which matters for sections personalised by a category score.

**UI flow:**
1. Click the **sliders button** at the right end of the viewing-as bar. It turns black, and the bar expands upward into the **score simulator panel**.
2. The panel shows one slider per score: "Overall score" (bold) and then each category, each with its % value on the right. Each slider's fill and thumb are colored by the tier its own value falls in.
3. Click a tier chip while the panel is open. All sliders jump to that tier's preset (e.g. Low: Overall 20%, About you 47%, Your current challenges 6%, Your goals 27%, Personalisation 0%).
4. Drag a **category** slider. The overall score is recalculated as the mean of the categories. If the overall crosses a tier boundary, the selected tier chip switches automatically and the canvas re-renders with that tier's content. The panel footer warns: "Moving one category shifts the overall score, so other blocks may flip tier."
5. Click the sliders button again to collapse the panel.

## 3. Select an element

**The user can:**
- select any section (container) or any block inside it, such as a heading or paragraph, to edit or personalise it.

**UI flow:**
1. Click an element on the canvas.
2. A thin light-blue **selection outline** appears around it.
3. The **element toolbar** appears just above its top-left corner:
   - Section: [comment] [personalize ◇]
   - Text block (heading, paragraph): [comment] [edit ✎] [personalize ◇]
4. If the element is personalised, either itself or through its parent section, the **version pill** appears above its top-right corner (see §8).
5. Clicking another element moves the selection. Only one element is selected at a time.

## 4. Edit text inline

**The user can:**
- edit a heading's or paragraph's text directly on the page;
- see dynamic fields as raw tokens while editing and as real sample values otherwise.

**UI flow:**
1. Select a text block, e.g. the heading "John, here is where your product stands".
2. Click **edit (✎)** in the element toolbar.
3. The block becomes editable, with a text caret in it. Merge tags now show as raw tokens with single braces: "{first_name}, here is where your product stands".
4. In the toolbar, the edit button is replaced by the **merge-tag button `{ }`**.
5. Type to change the text.
6. When the user leaves edit mode, the text renders with sample data again ("John, …").

## 5. Insert dynamic data (merge tags)

**The user can:**
- insert respondent-specific data into any text: quiz answers, scores, lead (sign-up form) details, scorecard info, links and other fields;
- browse fields by group or search for them;
- see a live sample value for every field before inserting it. Score fields follow the simulated scores from §2.

**UI flow:**
1. While editing text (§4), click **`{ }`** in the element toolbar. It turns black and the **merge-tag picker** opens under the toolbar, with a focused "Search merge tags" field.
2. The root list shows groups, each with "›": **Quiz answers**, **Scores**, **Lead**, **Scorecard**, **Links**, **Other**.
3. Click a group to drill in. A "‹ {group}" header appears and the list shows its items:
   - Quiz answers → one entry per question → **Question**, **Answer**, **Score**, **Value**
   - Scores → **Highest category name**, **Lowest category name**, then one entry per category plus **Overall** → **Tier**, **Percent**, **Relative percent**, **Actual**, **Out of 10**, **Out of 10 rounded**
   - Lead → **First name**, **Last name**, **Email**, **Completed date**, **Completed timestamp**, **Lead ID**
   - Scorecard → **Name**, **URL**
   - Links → **Result page URL** › (Dynamic result page, Default result page, each named result page), **PDF report URL** ›, **Landing page URL** ›
   - Other → **Question count**, **Response count**, **UTM source / medium / campaign / content / term**
4. Each insertable field shows its bold name with its sample value underneath (e.g. "First name / John", "Tier / Medium").
5. Click "‹" to go back up a level.

## 6. Control who sees a section

**The user can:**
- show a section to everyone (the default);
- show a section only to respondents in chosen score tiers, based on the overall score or a category score.

**UI flow:**
1. Select a section and click **personalize (◇)** in its toolbar. The button turns black and the **personalize popover** ("Personalize · Section", × to close) opens next to the section.
2. Under **"Who sees this?"**, a segmented control offers Everyone | Some visitors | Nobody. The default is **Everyone**, and the grey status on the right reads "Shown to everyone".
3. Click **Some visitors**. A sub-panel opens with [By score level] [By audience] [Sign-up], with **By score level** selected.
4. Choose the score in the select (e.g. "Overall score").
5. Click tier chips to include tiers ("● Low · 0–39", "● Medium · 40–79", "● High · 80–100"). Selected chips fill with their tier color.
6. The status updates live, e.g. "Shown only to Low and Medium scorers".
7. Click **Everyone** to remove the restriction.

## 7. Give a section different content per score tier

**The user can:**
- keep one **default content** for a section ("Everyone else" in the UI) and add a separate content **version** for each score tier;
- base the versions on the **overall score** or on **any one category score**;
- see which tiers have their own version and which still use the default content;
- turn versions off again and choose which single version everyone gets from then on.

**How versions resolve:** with versions off, everyone sees the default content. With versions on, a respondent whose score (from "Based on") falls in a tier that has its own version sees that version. Everyone else sees the default. If every tier has a version (3 tiers + default = 4 versions, the maximum), the default is never shown.

**UI flow: turn versions on and add a tier version**
1. Select the section and open the **personalize popover** (§6, step 1).
2. Switch **"Different versions by score"** ON. The toggle knob turns blue and moves right. The summary reads "On · 0 of 3 tiers differ".
3. In **"Based on"**, pick the score that drives the versions: "Overall score", "About you score", "Your current challenges score", "Your goals score", "Personalisation score".
4. The **version list** shows:
   - **Everyone else** (◆): the default content, e.g. "Also seen by Low, Medium, High".
   - One row per tier, e.g. "● Low 0–39 · Follows Everyone else", with an **Add version** button.
5. Click **Add version** on a tier, e.g. Low:
   - A green toast says "Added a Low version of this section. Its blocks start as copies of Everyone else."
   - The Low row now reads "Own version, nothing changed yet" (blue), with a **Reset** link and a black **Showing** badge if Low is the tier being previewed.
   - The Everyone else row reads "Also seen by Medium, High".
   - The **version pill** appears on the section: "● Low 2 versions ⌄".
6. Edit the section's text with Low previewed (§1, §4). The changes go into the Low version only. The row status changes to "1 block differs" (it counts changed blocks).
7. Repeat for other tiers. Rows that have their own version show **Edit**; the row for the version currently on the canvas shows **Showing**. Once all three tiers have versions, the Everyone else row is no longer listed and the summary reads "On · 3 of 3 tiers differ".

**UI flow: turn versions off**
1. In the personalize popover, switch **"Different versions by score"** OFF.
2. A prompt asks: "Turning versions off — which one should everyone get?"
3. Pick the default content or one of the tier versions. That becomes the section's single content for everyone. Or click **Cancel** to keep versions on.

## 8. Peek at a version with the version pill

**The user can:**
- see at a glance that the selected element is personalised, which version is on screen, and how many versions exist;
- temporarily view any version's content without changing the previewed tier.

**UI flow:**
1. Select a personalised section or any block inside it. The **version pill** appears above the element's top-right corner, e.g. "● Low 2 versions ⌄".
2. Click the pill. A dropdown lists the available content versions.
3. Click a version. The canvas shows that version's content (a peek).
4. Close the pill. The canvas reverts to the content it showed before the peek.

## 9. Edit the blocks inside a personalised section

**The user can:**
- edit any text, link or image block inside a personalised section per version, without setting up personalization on each block;
- change only some blocks for a tier. Blocks left unchanged keep following the default content, including in tiers added later.

**UI flow:**
1. Turn on versions for the parent section (§7). Its child blocks automatically take part.
2. Preview the tier to edit (§1).
3. Select a child block, e.g. the heading. Its version pill shows the parent's state ("● Low 2 versions ⌄").
4. Edit it (§4, §5). The edit is saved to that tier's version of the section.

The popover's helper text states the rule: "A section version covers every text, link and image block inside it. Anything you leave alone follows Everyone else, including tiers you add later."
