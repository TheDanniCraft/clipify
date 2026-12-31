# Feedback survey

`https://clipify.us/feedback` sends signed-in creators to a Formbricks survey. When they finish it, Clipify adds free Pro time to their account by itself. There is no link they could pass on.

1. `/feedback` adds the hidden field `clipify` to the survey link: the account, signed by Clipify.
2. Formbricks calls `/api/feedback` when the survey is finished.
3. Clipify checks both signatures and opens one admin gift for that account. The rules of gifts apply: once per person, added after other free Pro time, and saved for later while someone pays for Pro.

## Set up

1. In Formbricks, create a link survey with the hidden field `clipify`.
2. In the admin area, create a gift link with the months, the number of people and the end date. Never share this link: anyone who has it can open it without answering.
3. In Formbricks, add a webhook to `https://clipify.us/api/feedback` with only the trigger `responseFinished`, and only for this survey. Clipify has to be deployed with this route first.
4. Set these variables and restart Clipify:
   - `FEEDBACK_SURVEY_URL`: the link of the survey.
   - `FEEDBACK_GIFT_CODE`: the code at the end of the gift link.
   - `FORMBRICKS_WEBHOOK_SECRET`: the signing secret of the webhook.

Without `FEEDBACK_SURVEY_URL`, `/feedback` opens the dashboard. To stop the thank-you, end the gift link in the admin area.
