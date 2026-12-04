# Automated Inquiry & Viewing Triage Engine

A client-side sandbox that takes a messy tenant message, extracts structured fields
(property type, location, budget, move-in date, intent), matches it against live
inventory, assigns a lead status, logs a CRM row, and drafts a ready-to-send reply.

**Live demo:** https://<marco-ogeto>.github.io/inquiry-triage/

## How it works

1. **Parse** — regex extracts fields from unstructured text
2. **Match** — filters inventory by type, location, and budget fit
3. **Route** — assigns Priority / Nurture / Out-of-Budget based on completeness and match quality
4. **Reply** — generates a template reply tailored to the lead status

## Production upgrade path

The sandbox uses deterministic regex parsing so the demo never breaks and needs
zero API keys. In production, the `parseMessage()` function swaps for an LLM
webhook (Groq / OpenAI) to handle natural language the regex can't catch, and the
CRM row pushes to a real sheet (Airtable / Google Sheets / HubSpot).

## Built with

Plain HTML/CSS/JS. No build step, no dependencies, no server. Hosted on GitHub Pages.