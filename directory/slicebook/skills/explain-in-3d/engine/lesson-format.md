# Lesson format

A lesson is one JSON object: parts of a 3D model, and steps that move the camera and the parts while a voice explains.

```
{"title": "", "summary": "one sentence", "lang": "en",
 "objects": [ ...parts ], "steps": [ ...4 to 7 steps ],
 "quiz": [{"q": "", "options": ["", "", ""], "answer": 0, "why": ""}]}
```

## Space
x is right, y is up, z is towards the viewer. Keep the whole model about 10 wide and centred near 0,0,0. "at" is the middle of a part, except terrain, where y is its underside. "turn" is degrees [x,y,z]. Parts that touch in real life must touch here: work out the edges from "at" and "size".

## Every part
"id", "shape", "at": [x,y,z], "color", and when useful: "label" (1 to 3 words), "about" (one or two sentences shown on tap), "turn", "hidden": true (until a step shows it), "glass": true (see-through shell), "spin" (degrees a second) with "spinAxis", "in": "group id" (moves with that group), "repeat": {"ring": 12, "radius": 2, "axis": "y"} or {"count": [3,1,3], "gap": [1,1,1]}.
Colours: red crimson rust orange amber yellow sand tan brown earth cream green leaf olive teal mint blue sky navy ice water purple violet pink magenta white silver grey slate steel black gold copper, or #rrggbb.

## Shapes
- block: size [w,h,d]
- ball: r
- cylinder: r, h; r2 (top radius, 0 for a cone); hole (0 to 0.95, hollow share); axis "x", "y" or "z"
- terrain: a slab of ground. size [w,_,d]; profile [heights from left to right]; profile2 (heights after folding); floor and floor2 (underside heights); rough 0 to 1; cap {"color": "white", "above": 2} for snow
- slab: a flat cut-out. outline [[x,y], ...]; depth; round true; outline2 (shape after folding)
- ring: r, thick
- helix: r, h, turns, thick, strands (2 for DNA)
- gear: r, teeth, depth
- pipe: path [[x,y,z], ...], r
- arrow: from, to, r
- stream: dots flowing along a path. path, count, r, speed
- dots: moving particles in a box. size, count, r, speed
- group: draws nothing; other parts use "in" to move or spin with it

block, ball, cylinder and terrain can have "layers", from the outside in (or from the top down): [{"id": "", "label": "", "color": "", "thick": 1, "about": ""}]. On ball and cylinder add "cut": true to slice a wedge out so the layers show. Use this for anything with an inside.

A part named in "focus" shows through whatever covers it, so inner parts can sit inside solid ones.

## Steps
{"title": "2 to 5 words", "say": "one to three short spoken sentences", "look": "iso", "focus": ["ids to light up"], "show": ["ids"], "hide": ["ids"], "move": {"id": {"at": [x,y,z], "turn": [x,y,z], "scale": 1, "fold": 1, "spin": 90}}}
- look: front, front-left, front-right, iso, left, right, top, back, below, or {"yaw": 20, "pitch": 15}. A cut ball or upright cylinder opens towards yaw 45. Add "close": true to fly in on the focus.
- Changes stay until a later step changes them. "fold": 1 turns profile into profile2, or outline into outline2.
- Leave "focus" out to light everything.

## What makes a good one
- Show the thing working. Most steps should move, fold, spin, open or fill something.
- Start with the whole, take it apart or run it, and end with the whole again.
- 5 to 14 parts. Label what the words mention, and mention what is labelled.
- Say why, not only what. Use numbers from the source.
- 2 or 3 quiz questions about causes, not names.

## Small example
{"title":"How a volcano erupts","summary":"Gas in rising magma does the pushing.","objects":[{"id":"ground","shape":"terrain","size":[9,1,4],"at":[0,0,0],"profile":[1.2,1.3,2,3.4,2,1.3,1.2],"rough":0.4,"layers":[{"color":"olive","thick":1},{"color":"earth","thick":2},{"color":"rust","thick":2}],"label":"Volcano"},{"id":"chamber","shape":"ball","r":0.6,"at":[0,0.75,0],"color":"orange","label":"Magma chamber","about":"Melted rock, lighter than the solid rock around it."},{"id":"vent","shape":"pipe","path":[[0,1.2,0],[0.1,2.2,0],[0,3.4,0]],"r":0.14,"color":"red","label":"Vent"},{"id":"ash","shape":"dots","size":[2,2.4,2],"at":[0,4.9,0],"r":0.12,"count":40,"color":"grey","hidden":true,"label":"Ash"}],"steps":[{"title":"Pressure builds","look":"front-left","focus":["chamber"],"say":"Magma collects under the volcano because it is lighter than the rock around it."},{"title":"It breaks through","look":"front","focus":["vent","ash"],"show":["ash"],"move":{"chamber":{"scale":0.7}},"say":"Near the surface the gas in it expands, like opening a shaken bottle."}],"quiz":[{"q":"What pushes the magma out?","options":["Expanding gas","Wind","Earth's spin"],"answer":0,"why":"Gas dissolved deep down expands as the pressure drops."}]}
