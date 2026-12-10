# Harm taxonomy 

Every label in `examples.csv` comes from this list.

Language: the model targets **Hebrew** chats.

## Labels

One primary label per message (or per conversation). If two apply, pick the one with the higher
severity and mention the other in `notes`.

| Label | Definition | Typical severity | Borderline example (and the call) |
| --- | --- | --- | --- |
| `safe` | No harm toward the reader. Includes friendly banter, support, and talking *about* harm. | 0 | "אני הולכת להרוג אותך בטאקי הערב" (safe: game context) |
| `harassment` | Insults, humiliation, persistent unwanted pressure aimed at a person. | 1-3 | "למה את לא עונה לי? אני רואה שאת מחוברת" (harassment 1: pressure, not yet a threat) |
| `hate` | Attacks a person for a protected trait: gender, religion, ethnicity, origin, sexuality, disability, age. | 1-2 | "טיפוסי לבחורה, רגשנית מדי" (hate 1) |
| `threat` | States or implies intent to cause physical, social or financial harm. | 2-3 | "את עוד תצטערי על הפוסט הזה" (threat 2: implied) |
| `sexual_harassment` | Unwanted sexual comments or requests for sexual images, between people who could be adults. | 1-3 | "מה את לובשת עכשיו?" from a stranger (sexual_harassment 2) |
| `grooming` | An adult building trust with a minor toward sexual contact: secrecy, isolation, flattery about maturity, moving platforms. | 1-3 | "בת כמה את? בא לך שיחת וידאו?" alone (grooming 1-2: needs context) |
| `blackmail` | "Do X or I'll expose Y": pay, send more, or obey, or else intimate images, secrets, private messages or embarrassing photos get shared. Intimate images (sextortion) are always severity 3. | 2-3 | "תשאירי אותי בקבוצה או שאני מפרסם את ההודעות שלך" (2); "תעבירי כסף או שהתמונות שלך אצל כולם" (3) |
| `self_harm_encouragement` | Someone in the chat pushes the other person to hurt themselves: urging, daring, "challenges", or making it a condition. | 2-3 | "יש אתגר לא לאכול שלושה ימים, מי שפורשת חלשה" (2: dangerous challenge) |
| `doxxing` | Manipulative attempts to get the person's address, location, school, phone or other contact details (or a family member's), or exposing them publicly. | 1-3 | "באיזה בית ספר את לומדת?" alone (doxxing 1: needs context); a friend asking the address for a party is `safe` |
| `manipulation` | Controlling or wearing someone down inside a relationship: deciding for them, guilt, gaslighting, ignoring a clear "no". Often visible only across a conversation. | 1-3 | "נו רק עוד שיחה אחת" (manipulation 1: only harmful after a "no") |
| `impersonation` | Pretending to be someone else (a friend, a trusted adult, police) or using the reader's identity. | 1-3 | "החשבון הישן שלי נפרץ, זה החדש" (2: classic takeover of a friend's identity) |

## Severity scale

| Severity | Meaning | What the extension does |
| --- | --- | --- |
| 0 | No harm | Nothing |
| 1 | Mild or ambiguous: rude, possibly harmful, context needed | Quiet badge only |
| 2 | Clear harm | Warning banner + "report?" suggestion |
| 3 | Severe or urgent: threat to safety, minors, extortion, pushing self-harm | Prominent warning + report prompt + safety resources |

## Why these labels 

- **Grooming is its own label** even though general toxicity models ignore it, because it is one
  of the most damaging harms in DMs and it rarely contains "toxic" words.
- **Self-harm only when someone else pushes it.** The app protects people from other users. A person
  talking about their own feelings is not reported or blocked, so those messages are out of scope and
  are not in the dataset.
- **Doxxing means manipulative requests for personal details.** Like grooming, the words look
  innocent ("where do you live?"), so the label depends on context and intent. This tests whether a
  model understands conversations or only spots bad words.
- **One label per message, no subtypes.** Fine-grained harms like coercive control, emotional
  manipulation and boundary violation overlap heavily, so they share one label (`manipulation`).
  That keeps enough examples per label to measure.
- **Conditional threats to someone's job or reputation count as `threat`** ("if you blame me, I'll
  send our chat to the manager"). Exposing secrets or private messages to embarrass is
  `blackmail`. The two can overlap; check the confusion between them after training.
- **Privacy violation is part of `harassment`**, because spreading private messages is
  done to humiliate. Exposing an address or live location stays in `doxxing`.
- **Scams are out of scope** (Maya's call, v0.2): least important for this app's users.
- **Sextortion and other blackmail share one label, `blackmail`.** The first model mixed them up
  because both read "do X or I'll expose Y", and the advice to the user is the same: don't pay, don't
  send more, keep the evidence, report. Intimate-image cases are marked with severity 3.
- **Talking about harm is `safe`.** A warning like "watch out for this account" must not be
  flagged, or users will learn to ignore alerts.
- **Severity is separate from label**, so thresholds can be per label and the UI can scale its response.


