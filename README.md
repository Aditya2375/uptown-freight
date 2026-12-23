# UPTOWN

A browser game about a truck, a house, and the town directly above you.

You drive on the inside of a ring. Gravity points outward, away from the ring's axis, so the
valley wraps up and over your head and the far side of it is literally the ceiling. Uptown is
up there. The road does not go there. The Cut does not either, because the Cut is fifty metres
of nothing clean across the valley.

So you jump it.

## The one idea

**The faster you go, the lighter you are.** Lift rises with the cube of your ground speed. Past
about 140 km/h the truck stops pressing on the road and starts coming off it, and the harder you
are going when you leave, the further it throws you.

That is also the problem. Light means no grip and no brakes, and a light truck is a bad thing to
arrive in.

**SPIN makes you heavy.** Hold it and the truck weighs double: it stays planted, the brakes work,
and it corners. It is the only way to build speed for the Cut without floating away first, and
the only way to shorten a jump you have already committed to.

So the loop is: spin to stay down, wind it up, let go at the lip, steer the arc, land with the
house still a house.

## Playing

| | |
|---|---|
| `W` / `↑` | throttle |
| `S` / `↓` | brake (only works while you have weight) |
| `A` `D` / `←` `→` | steer, and in the air, bend the flight path |
| `SPACE` | spin. weigh double |
| `R` | restart the job |
| `M` | sound |
| `Esc` | back to the menu |

On a phone, the pedals are bottom right and the steering is bottom left.

Six jobs, each with a heavier or more fragile load and more traffic. The clock is the joke:
the sign at the depot says UPTOWN 20 MIN because that is how long the long way round takes.

## Under the bonnet

- Three.js r150, vendored in the repo. No build step, no bundler, no npm install. Open
  `index.html` and it runs.
- One ring, radius 96 m. The terrain is a height field on the inside of that cylinder: hills,
  a river gorge, the Cut, and two flattened plateaus for the depot and the drop-off.
- Physics is a fixed 120 Hz step written by hand: surface contact against the height field,
  tangential lift, lateral grip that scales with weight, a ballistic air phase.
- Everything you can see is generated in code at load: the terrain mesh and its field colours,
  every house, tree, bale, cow, pole and wire, the viaduct, the road texture, the hay, the
  target painted on the pad. There are no image or model files in this repository.
- Sound is WebAudio oscillators and noise. No audio files either.
- No analytics, no network calls except the two font files from Google Fonts.

## Honest limits

- The truck cannot fly over the middle of the ring and land on the ceiling town. It jumps the
  Cut and then drives the rest of the ring, which is what the physics allows.
- The house has a damage number rather than a soft-body model. It does not actually fall apart.
- Traffic is decorative plus a collision box. It does not react to you.
- One ring, six jobs. No save beyond your best times in localStorage.

MIT licensed. Built by Instinct.
