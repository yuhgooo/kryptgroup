---
cssclasses:
  - jarvis-home
---

> [!core]
> ![[orb-sphere.webp|180]]![[orb-ring.webp|180]]![[orb-gauge.webp|180]]![[orb-sweep.webp|180]]![[orb-core.webp|180]]

# Jarvis

> [!nav]
> At your service. Say "good morning" for a briefing.
>
> [[Jarvis|Who it is]] [[Memory|What it knows]] [[Inbox|Quick thoughts]]

> [!hud]
> > [!todo] To do
> > ```query
> > task-todo:/./ -path:Templates -path:Skills
> > ```
>
> > [!project] Projects
> > ```base
> > filters:
> >   and:
> >     - file.inFolder("Projects")
> > formulas:
> >   touched: file.mtime.relative()
> > properties:
> >   file.name:
> >     displayName: Project
> >   formula.touched:
> >     displayName: Last touched
> > views:
> >   - type: table
> >     name: Projects
> >     order:
> >       - file.name
> >       - formula.touched
> >     sort:
> >       - property: file.mtime
> >         direction: DESC
> >     limit: 8
> > ```
>
> > [!recent] Lately
> > ```base
> > filters:
> >   and:
> >     - file.ext == "md"
> >     - file.name != "Home"
> >     - '!file.inFolder("Templates")'
> >     - '!file.inFolder("Skills")'
> >     - file.name != "CLAUDE"
> > formulas:
> >   touched: file.mtime.relative()
> > properties:
> >   file.name:
> >     displayName: Note
> >   formula.touched:
> >     displayName: Changed
> > views:
> >   - type: table
> >     name: Lately
> >     order:
> >       - file.name
> >       - formula.touched
> >     sort:
> >       - property: file.mtime
> >         direction: DESC
> >     limit: 6
> > ```
>
> > [!skill] Skills
> > - [[Morning briefing]]
> > - [[Evening review]]
> > - [[Plan a project]]
> >
> > Add a note to `Skills` to teach it something. Put `when:` at the top, so it knows when to use it.
