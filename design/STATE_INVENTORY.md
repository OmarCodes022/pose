# posé — State Inventory (design parity spec)

Source of truth: `design/pose.dc.latest.html` (pulled from claude.ai/design
project `df460615…`, Android variant). Reference screenshots:
`design/reference/<screen>-NN-<state>.jpg`. Captured by driving the live
prototype into each state — **the unit of parity is a STATE, not a screen.**

Legend for parity column:
- **MATCH** app already has this surface (verify pixels)
- **GAP** design has it, app is missing or wrong — build it
- **INVENTED** app has something the design does NOT — remove/replace

The 21 design screen keys: `login, onboarding, inbox, newchat, conversation,
customer, calendar, newBooking, services, serviceEdit, hours, flow, behavior,
rules, address, applang, privacy, sms, settings, whatsapp` (+ shared overlays).

---

## 1. login  → `login-01-default.jpg`
| State | Ref | Parity |
|---|---|---|
| default (logo, hero "Your inbox, quietly handled", Continue with Google / email, terms line) | login-01 | MATCH (verify) |
| email-entry expanded (tap Continue with email) | — | GAP: capture + verify |

## 2. onboarding  → `onboarding-01-studio.jpg`, `onboarding-02-connect.jpg`
| State | Ref | Parity |
|---|---|---|
| step 1 — studio setup (business name, language multi-select w/ DEFAULT, 2-dot progress, close X) | onboarding-01 | GAP: verify multi-select + progress dots |
| step 2 — Connect WhatsApp (QR + pairing code + expiry, "Enter posé") | onboarding-02 | GAP: verify |

## 3. inbox  → `inbox-01..04`
| State | Ref | Parity |
|---|---|---|
| default list (AI-on pill, avatar, search, approval banner, All/Unread, rows w/ channel glyph + APPROVE chip + unread count + presence dot) | inbox-01 | MATCH (verify chips) |
| Unread filter | inbox-02 | MATCH |
| search active (filtered + clear ✕) | inbox-03 | MATCH |
| approval-filter (banner is a toggle → shows only pending-approval convs, ✓ on banner) | inbox-04 | GAP: verify banner acts as filter |
| empty state (no conversations) | — | GAP: capture + verify |

## 4. newchat  → `newchat-01-default.jpg`
| State | Ref | Parity |
|---|---|---|
| default (search name/phone, CONTACTS list, REGULAR badge, "No number on file") | newchat-01 | GAP: confirm screen exists in app |

## 5. conversation  → `conversation-01..03`
| State | Ref | Parity |
|---|---|---|
| default — flow progress bar (Greeting/Service/Slot/Details/Confirm), AI-paused/awaiting-approval banner, bubbles, POSÉ AI label, ✓✓ status, date dividers, Missed-call card, channel pill, "typing takes over" input | conversation-01 | GAP: verify flow bar + missed-call card |
| **msgMenu sheet** (react row ❤️👍😊🙏✅😮 · Reply/Forward/Copy · Edit · Delete · Cancel) | conversation-02 | **GAP (the big miss)** — app shows inline Edit/Delete on the bubble = **INVENTED**, must be removed and replaced by this sheet |
| attach menu (Photo/Camera/Document/Location) | conversation-03 | GAP: build |
| AI-replying / typing indicator (auto + last msg is customer) | — | GAP: capture; app has an approximation |
| take-over composer (typing takes over → Resume AI) | — | GAP: capture + verify |
| "2 NEW MESSAGES" divider / scroll-to-bottom | — | GAP: verify |
| approval card inline (Confirm/Decline) | — | GAP: verify vs design |

## 6. customer  → `customer-01-default.jpg`, `customer-02-history.jpg` (reached via conversation kebab "…")
| State | Ref | Parity |
|---|---|---|
| default (avatar, Régulier·Paris, phone, client-since, Call/Open chat/Block, stats 14/12/1/1, editable TAGS w/ ✕ + Add tag, editable PRIVATE NOTES) | customer-01 | MATCH-ish (tags/notes editable per #adf70cc8; verify) |
| history list (UPCOMING/COMPLETED/NO-SHOW badges + price) | customer-02 | GAP: verify badges |

## 7. calendar  → `calendar-01-day.jpg`, `calendar-02-bookingdetail.jpg`, `calendar-03-week.jpg`
| State | Ref | Parity |
|---|---|---|
| day view (Day/Week toggle, date nav + TODAY, timeline, NOW marker + red dot, status-tinted blocks) | calendar-01 | MATCH (verify NOW line) |
| week view (day rows, status-colored time chips, Closed italic, New booking) | calendar-03 | MATCH (verify chips) |
| booking-detail sheet (AWAITING badge, Confirm booking, Open chat/View contact, Reschedule, Cancel) | calendar-02 | GAP: verify sheet chrome |

## 8. newBooking  → `newbooking-01-default.jpg`
| default (SERVICE picker, CUSTOMER, DATE/TIME, "manual bookings skip AI" note, Create booking) | newbooking-01 | MATCH (verify) |

## 9. services  → `services-01-default.jpg`
| list (service rows w/ color dot, duration·price, ACTIVE/INACTIVE, Add service) | services-01 | MATCH (verify INACTIVE dim) |

## 10. serviceEdit  → `serviceedit-01-default.jpg`
| default (NAME&DESC [FR lang badge], DURATION/BUFFER/PRICE, INSTRUCTIONS FOR THE AI, Active toggle, Save top+bottom) | serviceedit-01 | MATCH (verify per-lang badge) |

## 11. hours (Availability)  → `hours-01-default.jpg`
| weekly hours rows + Closed, EXCEPTIONS list (CLOSED badges), + Exceptions | hours-01 | MATCH (verify exceptions) |

## 12. flow (Conversation flow)  → `flow-01-default.jpg`
| step rows (drag handle, number, REQUIRED/OPTIONAL, toggle) + Add a step | flow-01 | MATCH (verify drag handle + reorder) |

## 13. behavior (AI & languages)  → `behavior-01-default.jpg`
| languages list (DEFAULT badge), Tone segmented, Message length segmented, "tu" toggle, emoji toggle | behavior-01 | MATCH (verify segmented controls) |

## 14. rules (Booking rules)  → `rules-01-default.jpg`
| Confirmation window, Approval timeout, Hold/Auto-approve segmented, Overbooking, Quiet hours | rules-01 | MATCH (verify segmented; app keeps editable inputs) |

## 15. address (Address & access)  → `address-01-default.jpg`
| STUDIO ADDRESS, ACCESS NOTES, "Share only after confirmation" toggle + explainer | address-01 | MATCH (verify) |

## 16. applang (App language)  → `applang-01-default.jpg`
| language radio list (English ✓, Français, Español, Português, Русский…) | applang-01 | MATCH selector; **GAP: app i18n not implemented (only switches a label)** |

## 17. privacy (Data & privacy)  → `privacy-01-default.jpg`
| "Stored in EU (RGPD)" note, Keep conversations for (12 months), Export my data, Delete everything | privacy-01 | GAP: app keeps a type-to-confirm gate; verify + wire export/delete |

## 18. sms  → `sms-01-active.jpg`
| Active state (icon, number, "Dedicated SMS line", explainer, SMS number row) | sms-01 | **GAP: no SMS backend at all — app shows honest "not connected"** |

## 19. settings  → `settings-01-top.jpg`, `settings-02-bottom.jpg`
| profile card, App language row, AI kill switch toggle, YOUR STUDIO (Services/Availability/Flow/AI&languages/Booking rules/Address), CONNECTION&DATA (WhatsApp Linked / SMS Active / Data&privacy), Sign out | settings-01/02 | MATCH (verify row icons + statuses) |

## 20. whatsapp  → `whatsapp-01-linked.jpg`, `whatsapp-02-scan.jpg`
| linked (✓, number, Active just now, Re-link device, Simulate a disconnection) | whatsapp-01 | MATCH (verify) |
| scan-to-link (QR, "link with a code instead" K7QX-9F2M, expiry, Save) | whatsapp-02 | MATCH (we built this; verify countdown) |
| disconnected / error states | — | GAP: capture + verify |

## 21. Shared overlays / chrome
- bottom tab bar (Inbox/Calendar/Settings) — verify active-tint + icons
- AI-on/off pill (header) — verify
- toast / confirmation dialogs — GAP: capture

---

### Cross-cutting parity actions
1. **conversation msgMenu** — remove invented inline Edit/Delete, build the sheet (reactions + Reply/Forward/Copy/Edit/Delete). Highest priority.
2. **attach menu** — build Photo/Camera/Document/Location.
3. **i18n** — applang currently cosmetic; real app-language switching missing.
4. **sms** — entire channel missing (see Backend-Gap Ledger).
5. Capture-and-verify the remaining un-shot states above before their agent starts.
