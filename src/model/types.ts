// SPDX-License-Identifier: AGPL-3.0-only
// SPDX-FileCopyrightText: 2024–2026 Lionsville Group BV

/**
 * What a landscape is made of.
 *
 * The domain half of what used to be one 720-line contract file shared by a
 * package and its host. The other half — the editor's props, its export
 * options, the decorations a caller could hand it — was never the model and is
 * in `editor/props.ts`; the markdown render options are in `documentation/`,
 * and `WindowChrome` had a twin in `platform/windowChrome.ts` that survived.
 *
 * What is left imports nothing, which is the point: every module may read these
 * types, and none of them drags React in by doing so.
 *
 * These field names were the interchange format's as well, while there was one
 * (ADR-0018). They are the working file's now, and the same rule holds for the
 * same reason: a name in a file somebody has on disk does not get renamed for
 * tidiness. The one exception ADR-0012 §5 makes is `connections`, which became
 * `relations` because the list stopped being only connections; the working
 * format followed the model at version 4.
 */

/** The Lionsville aspect superset; element aspect keys may also be custom slugs. */
export type AspectKey =
  | 'platform'
  | 'cicd'
  | 'dr'
  | 'security'
  | 'monitoring'
  | 'backup'
  | 'compliance'
  | 'cost';
export type AspectStatus = 'managed' | 'partial' | 'none' | 'atRisk';

/** Per-aspect state on an element; `note` is the per-application description. */
export interface AspectEntry {
  status: AspectStatus;
  /**
   * Read off the rows rather than typed (ADR-0013): the platform badge of an
   * application that says which platform it is hosted on. Never written to
   * a file — `withDerivedAspects` adds it on the way to a screen.
   */
  derived?: true;
  note?: string;
}

/**
 * Whether what a record says has been checked (ADR-0047): `confirmed`, or
 * `assumed`, which a row says as a word and a card draws dashed. Absent is
 * nobody having said, which is every record from before format 17, and is
 * neither: an old landscape does not turn dashed overnight.
 */
export type Certainty = 'confirmed' | 'assumed';

export const CERTAINTIES: readonly Certainty[] = ['confirmed', 'assumed'];

export function isCertainty(value: unknown): value is Certainty {
  return (CERTAINTIES as readonly unknown[]).includes(value);
}

/** One configured aspect column on a layer7 diagram (ordered). */
export interface AspectConfigEntry {
  /**
   * What per-element aspect values are filed under. Stable for the life of the
   * column: renaming a column must not orphan every status already recorded
   * against it, so the label moves and this does not.
   */
  key: string;
  label: string;
  /**
   * What the badge cell shows, when the derived code is wrong. Absent = the
   * curated code for a superset key, else derived from the label.
   */
  code?: string;
}
/**
 * What a thing IS (ADR-0012 §4) — which stopped being the same question as how
 * it is drawn.
 *
 * Six words, four of them the business layer's. Three kinds left: an
 * `externalSystem` was an `application` somebody else owns (`outside`), and an
 * `inputChannel` and a `managementTool` were an `application` in a band of the
 * board (`DiagramMember.zone`). Each was a drawing decision or a category
 * wearing a kind's clothes, and each had a second meaning it could not carry —
 * the same portal is a channel on one board and a system on another, and
 * "external" meant both *outside this organisation* and *not the subject of
 * this board*. What they drew as is {@link ./kinds.NodeFigure}, derived.
 *
 * `actor`, `step`, `function` and `process` are trees: `parentId` and `order`
 * make the depth, and depth is what the sheet draws from — an area, a
 * grouping, a capability; a journey, a phase, a step. The model does not know
 * those words.
 *
 * `platform` is the seventh, and the physical view's (ADR-0013): a cluster, a
 * broker, a bus, a firewall, the tooling — what an application runs on and
 * what it uses, which is somebody else's to own and this application's to
 * name. A tree as well: a namespace under a cluster under a cloud account.
 *
 * `platformService` is the eighth (ADR-0014): the offering — *Container
 * platform*, *Message brokering*, *Managed Postgres* — what a team asks for
 * and a platform team is accountable for, independent of the product that
 * delivers it this year. In TOGAF's terms the platform is the solution
 * building block and this is the architecture building block; in ArchiMate's
 * it is the technology service. A tree like every other kind, and on the
 * technology layer with the platform: a business function is what the
 * enterprise does, a technology service is what a platform team offers, and
 * the two never share a layer.
 */
export type ElementKind =
  /** A party, stakeholder, role, team, or a group of them. */
  | 'actor'
  /** A journey, its phases and its steps. Ordered: a journey reads left to right. */
  | 'step'
  /** A responsibility area, a grouping, a capability. */
  | 'function'
  /** A business process; its page holds the ```bpmn fence. */
  | 'process'
  | 'application'
  /** A container inside an application (C4). */
  | 'component'
  /** Technology: what runs the applications and carries their interfaces (ADR-0013). */
  | 'platform'
  /** Technology offered: what a platform team is accountable for, and a platform realises (ADR-0014). */
  | 'platformService'
  /**
   * An architecture building block (ADR-0043): what every solution reuses
   * rather than rebuilds, said by what it must provide and in which uses,
   * with the solutions that could deliver it. A concept, on no layer.
   */
  | 'buildingBlock';
/**
 * What a platform IS, as far as the model needs to know (ADR-0014).
 *
 * Three values, because after the offering became a kind of its own the only
 * distinction left for the model to make about a platform is what it is:
 * a `place` is something a container is `hostedOn` — a cluster, a namespace,
 * a machine, an account — and what the deployment boxes draw; a `service` is
 * something consumed — a broker, a bus, a gateway, a vault; a `network` is a
 * segment, a firewall, a link. What SORT of technology it is, in the sense
 * the closed category this replaced reached for, is now the service it
 * realises, which the enterprise authored rather than this file.
 *
 * `service` is what a platform with nothing said reads as: a wrong `place`
 * puts a spurious box on a deployment diagram, a wrong `service` puts nothing
 * anywhere.
 */
export type PlatformArchetype = 'place' | 'service' | 'network';
export type Layer7Zone =
  | 'actors'
  | 'inputChannels'
  | 'externalSystems'
  | 'landscape'
  | 'management';
/** Element lifecycle stage — closed set, defaults to 'live' (see model-mapping). */
export type Lifecycle = 'planned' | 'live' | 'retiring' | 'retired';
/**
 * When each phase begins. Declared here rather than imported, because this file
 * imports nothing at all — it is the bottom of the model and stays there.
 * `lifecycle.ts` re-exports the same shape and owns the arithmetic over it.
 */
export type LifecycleDates = Partial<Record<'live' | 'retiring' | 'retired', string>>;
/** The key this element has in the file — see `keys.ts` for where it comes from. */
export type ElementId = string;

/**
 * Root-box shape override for a node; absent = each kind's current shape.
 * `figure` is the actor stickman (U7c/D11) — actor-only; other kinds ignore it
 * and fall back to their default shape. `store` is a container that keeps data, drawn
 * as the cylinder a reader looks for: container-only, the same rule the other way.
 */
export type NodeShapeVariant = 'rounded' | 'sharp' | 'subtle' | 'figure' | 'store';

/**
 * Where a unit's own reporting line lands (ADR-0039 §3), and a holder's own
 * (ADR-0039, amended 17 October 2026): the scope that keeps the unit, by
 * path, the unit, and the role — and, where one is named, the one holder of
 * that role there it lands on, by register id; otherwise every holder.
 */
export type UnitLineTarget = { scope: string; unit: ElementId; role: string; person?: string };

/**
 * A reporting line said on one unit (ADR-0039 §3): `solid` is a line
 * manager's, `dotted` a functional line that decides nothing. No `to` says
 * the role reports by nesting here, whatever its type says.
 */
export type UnitReportingLine = {
  role: string;
  to?: UnitLineTarget;
  kind: 'solid' | 'dotted';
  /** `yyyy-mm-dd`, the first day. */
  from?: string;
  /** `yyyy-mm-dd`, the last day. */
  until?: string;
};

/**
 * How big a node draws its icon; absent = `small`.
 *
 * `small` is the header mark the nodes have always drawn (≈14 px, beside the
 * name). `large` promotes it to a ≈28 px mark leading the body, for a diagram
 * that is read from a distance or across a room — the icon then carries the box
 * and the name annotates it, rather than the other way round.
 */
export type NodeIconSize = 'small' | 'large';

/**
 * Where a layer stands inside the application it is a layer of, or a block inside its
 * layer: the row, from the top. Those in one row stand side by side, in the order they
 * are listed.
 */
export interface CategoryPlace {
  /** `Serving`, or `Serving > Search` for a block in it. */
  name: string;
  row: number;
}

export interface DesignElement {
  id: ElementId;
  kind: ElementKind;
  /**
   * Present = this record is a **stand-in**: the thing is defined in another
   * scope, and this one only draws it and says what it means from here
   * (ADR-0012 §3).
   *
   * The value is the path of the scope where the owning definition was last
   * seen — a cache, watched for drift exactly as `name` is, and rewritten by a
   * refresh rather than by a person. Absent = this record is a **definition**,
   * and the deepest definition in the tree is the one that answers for the
   * thing (`projects/scopeIndex.ts`).
   *
   * What a stand-in may carry besides its two caches is its presentation.
   * Its `description` is shown as the owner's — read from the scope that
   * defines the thing, maintained there — and everything under *the owner's
   * detail* below is ignored on a stand-in and reported if present;
   * `projects/mayEdit.ts` is the one function that says so.
   *
   * A plain string rather than a typed path, like `scopes` below and for the
   * same reason: this file imports nothing at all, and what a scope IS belongs
   * to `projects/`.
   */
  ref?: string;
  /**
   * The one thing this sits inside (ADR-0012 §3).
   *
   * It was `parentApplicationId` while a component inside an application was
   * the only containment there was. The business layer needs the same field to
   * say a function's area, a step's phase and an actor's group of actors, and
   * one parent is what a tree wants — so the field lost the word that named
   * only one of its uses. Format 3 still writes the old spelling
   * (`adapters/folder/format/folderFormat.ts`), and stops at format 4.
   */
  parentId?: ElementId;
  /**
   * Where this sits among its siblings, low first (ADR-0012 §3).
   *
   * Only where order is a DECISION — a journey reads left to right, and the
   * phases of one are not alphabetical. Absent everywhere else, because a list
   * that carries an order nobody chose is a list two people renumber for
   * nothing. Ties fall back to the order the list already has.
   */
  order?: number;
  /**
   * A `step` only: the actor whose own path this step is (ADR-0012 §4).
   *
   * One journey is rarely one path — a key account runs differently from a
   * customer who orders directly — so the sheet draws a row per lane under the
   * same phases. Absent means the common row, which is the one every lane
   * shares. Everything else about a lane is derived from where it has steps;
   * see `business/lanes.ts`.
   */
  lane?: ElementId;
  name: string;
  /** What it belongs to: a layer, or a layer and a block in it (`Serving > Search`, `model/categories.ts`). */
  category?: string;
  /** An application's or a container's own layers and blocks, and where each stands inside it (ADR-0053). */
  categories?: CategoryPlace[];
  vendor?: string;
  technology?: string;
  /**
   * A `platform` only: what it is (ADR-0014). Absent reads as `service`,
   * through {@link ./relations.platformArchetypeOf}, so a file that says
   * nothing draws no box it did not ask for.
   */
  platformArchetype?: PlatformArchetype;
  /**
   * A `platformService` only: offered for use beyond the team that maintains
   * it (ADR-0014). `true` or absent, like `outside`, so nothing has to write
   * down that a thing is its own team's.
   *
   * Explicit, because organisations draw this line differently and a model
   * that guessed would be wrong in a way nobody could correct. Where nobody
   * has said, the tree still knows: a service assigned to one actor and used
   * by an application whose own team is another is being offered, which is a
   * finding on the service (`check.offeredNotShared`) rather than a value —
   * the same pattern as the platform badge, where a value somebody typed
   * wins and is left as typed.
   */
  shared?: true;
  description?: string;
  /**
   * Nobody in this organisation owns it (ADR-0012 §3).
   *
   * A fact about the world, and one of the three separate things "external"
   * used to mean at once. `true` or absent — never `false`, so nothing has to
   * write down that a thing is ours.
   */
  outside?: true;
  /** Which {@link ElementKind} `actor` it belongs to, when that has been said. */
  partyId?: ElementId;
  /**
   * A `function`: which domains the organisation has assigned it to
   * (ADR-0012 §3) — the *top-down* half of who owns a capability.
   *
   * A path per domain, as a plain string until scopes are a type of their own.
   * The other half is *claimed* — a domain holding a stand-in of it — which is
   * derived from the tree and arrives with scopes; until then this is the only
   * half there is, and a function with none is what the sheet's *not yet
   * mapped* band is made of (§9).
   *
   * A **unit** (an actor with a `unitTypeId`, ADR-0036 §3): the domains it
   * serves, in the same words. Absent means the scope it is filed in. A unit
   * that serves several is filed in the scope above them and names each here,
   * which its type's `spans` says it may.
   */
  scopes?: string[];
  /**
   * An `actor` only: the organisation's kind of unit this actor is, by the id
   * of a unit type of the operating model (ADR-0036 §3). An actor with one is
   * a **unit**, and holds the roles its type says; one without stays a party,
   * a stakeholder or a team, as before.
   */
  unitTypeId?: string;
  /**
   * A unit only: role slots beyond those its type holds, each a role of the
   * operating model by id with how many of it — at least `min`, at most `max`
   * where said (ADR-0036 §3). The same shape as a unit type's slots, declared
   * here because this file imports nothing.
   */
  extraSlots?: { role: string; min: number; max?: number }[];
  /**
   * A unit only: reporting lines of its own (ADR-0039 §3), each from the
   * holders of `role` here to the holders of `to.role` in the unit `to.unit`,
   * kept in the scope `to.scope` — a path, so a scope moved readdresses it. A
   * line of its own replaces its type's line of the same kind for that role on
   * the days it runs; one with no `to` says the role reports by nesting here.
   */
  reportingLines?: UnitReportingLine[];
  /**
   * Which phase it is in, and — with {@link DesignElement.lifecycleDates} — when
   * (ADR-0009). Meaningful on a function and an actor as well as an application
   * since ADR-0012 §8: a capability can be being built, and a partner can be
   * being onboarded.
   */
  lifecycle: Lifecycle;
  /**
   * When each phase begins, `yyyy-mm-dd` (ADR-0009). Absent throughout — which
   * is the default and stays the default — means this element answers the same
   * phase on every day, exactly as it did before dates existed. See
   * {@link ./lifecycle}.
   */
  lifecycleDates?: LifecycleDates;
  /** What replaces this when it retires. Feeds the roadmap's checks. */
  successorId?: ElementId;
  /**
   * Who answers for this application.
   *
   * A field rather than a row in the documentation template, for the reason
   * that template's own comment gives: a question with two places to answer it
   * has two answers. The row left the template when this arrived.
   *
   * A person picked from the register, or text as typed (ADR-0036 §8): the
   * shape of `model/person.ts`'s `PersonRef`, declared here because this file
   * imports nothing. Where nobody wrote one, an application's owner may be
   * worked out on the day from the operating model's rule (`model/owners.ts`),
   * and is never stored.
   */
  owner?: string | { readonly person: string };
  isManaged: boolean;
  /** Keyed by aspect key (superset or custom slug). */
  aspects: Record<string, AspectEntry>;
  /**
   * A function only: its value on each aspect the organisation keeps a scale
   * for, by the aspect's key (ADR-0046). Kept apart from `aspects`, whose
   * entries are a status a badge says: a rating is a number a heat map reads.
   * A value outside its scale stays as written and reads as unrated
   * (`model/aspectScale.ratingOn`), so narrowing a scale loses nothing.
   */
  ratings?: Record<string, number>;
  /** Whether what this says has been checked (ADR-0047). Absent: nobody has said. */
  certainty?: Certainty;
  /**
   * Per-element presentation overrides (U6a). Each is absent-means-inherit: the
   * accent falls back to the theme category strip (card) / surface tint (others),
   * the shape to each kind's current radius, and the logo to today's glyph.
   * Only a value the user explicitly set is present.
   */
  accentColor?: string;
  shapeVariant?: NodeShapeVariant;
  /** Curated logo key resolved by the frontend registry (U6b); absent = no logo. */
  iconKey?: string;
  /** See {@link NodeIconSize}; absent = `small` (the header mark). */
  iconSize?: NodeIconSize;
  /**
   * A step's or an actor's picture on a sheet's poster (ADR-0048): a shipped
   * icon's name, or a content address (`sha256:` and the digest) in the scope's
   * images. Beside `iconKey`, which is a mark on a board's card and names a
   * registry only.
   */
  icon?: string;
  /** A building block's capabilities: what it must provide (ADR-0043 §2). On a `buildingBlock` only. */
  capabilities?: BlockCapability[];
  /** A building block's usage contexts: the uses it serves, said in words, each with what it needs (ADR-0043 §2). */
  contexts?: UsageContext[];
  /** A building block's catalogue of solutions: what could deliver it, never how well (ADR-0043 §3). */
  sbbs?: SolutionBlock[];
}

/** A level on a Harvey ball: not at all, a quarter, a half, three quarters, fully (ADR-0043 §6). */
export type BlockLevel = 0 | 1 | 2 | 3 | 4;

/** One thing a building block must provide (ADR-0043 §2). */
export type BlockCapability = {
  id: string;
  text: string;
  /** Not covered fully, and a solution fails whatever its fit (§5). */
  must?: true;
  /** A function on a business sheet this capability serves, by id. */
  function?: ElementId;
  /** A principle's aspect it delivers: the principle where it is kept, and the aspect's number. */
  aspect?: { scope: string; id: string; number: number };
};

/** A use the building block serves, said in words, and how much it needs of each capability there (ADR-0043 §2). */
export type UsageContext = {
  id: string;
  name: string;
  description?: string;
  /** By capability id; absent is 0, not needed. */
  needs: Record<string, BlockLevel>;
};

export type SolutionSort = 'product' | 'service' | 'inHouse';
export type SolutionBlockStatus = 'candidate' | 'evaluated' | 'inUse' | 'retired';

/** A solution in a building block's catalogue (ADR-0043 §3): what it is, never how well it fits. */
export type SolutionBlock = {
  id: string;
  name: string;
  supplier?: string;
  sort: SolutionSort;
  status: SolutionBlockStatus;
  /** The landscape elements that are this solution, by id. */
  elements?: ElementId[];
};

/** Line dash style for a relation; absent = solid. */
export type EdgeLineStyle = 'solid' | 'dashed' | 'dotted';
/** Path shape for a relation; absent = smooth (today's smooth-step default). */
export type EdgeRouting = 'smooth' | 'orthogonal' | 'straight' | 'curved';
/** Per-end arrowhead; absent = derive from `isBidirectional`. */
export type EdgeArrowhead = 'none' | 'arrow';

/**
 * What one row joining two elements MEANS (ADR-0012 §5).
 *
 * A closed set, and deliberately a short one: five words carry the business
 * layer and the application layer both, where a relation per pair of kinds
 * would carry neither. `flow` is the line this tool has always drawn — an
 * interface between two applications — and every other member is a statement
 * about coverage rather than about traffic.
 *
 * Two more since ADR-0013, and they are the physical view's: an application
 * or a component `uses` a platform — a service consumed: the broker, the
 * source forge, the firewall — and is `hostedOn` one — where it runs: a
 * namespace, a machine, a cloud account. The distinction is the one every
 * technology model in the market makes (ArchiMate's serving against its
 * assignment), and it is the relation's to carry rather than the kind's.
 *
 * And one between two units since ADR-0036 §7: a unit `interacts` with
 * another, in one of Team Topologies' three modes ({@link InteractionMode}),
 * for the days the row holds. It is how an organisation says which of its
 * units work together, so that an interface between their applications can
 * be held against it (the Conway map).
 */
export type RelationType =
  | 'flow' | 'supports' | 'serves' | 'realises' | 'assigned' | 'uses' | 'hostedOn' | 'interacts';

/**
 * How two units work together (ADR-0036 §7), in Team Topologies' three
 * modes: side by side on one thing (`collaboration`), one providing what the
 * other consumes with little to agree each time (`service`, X-as-a-Service),
 * or one helping the other learn or adopt something (`facilitating`).
 */
export type InteractionMode = 'collaboration' | 'service' | 'facilitating';

/**
 * A line's own fields, with nothing said about what it means.
 *
 * The shape the interchange format calls a connection, and — because only a
 * `flow` is ever drawn on a canvas — the shape `layout/` routes. A
 * {@link Relation} is one of these with its type said out loud; the working
 * format writes the type, and the interchange, which is a contract with other
 * tools, exports the flows alone (ADR-0012 §11).
 */
export interface DesignConnection {
  id: string;
  sourceId: ElementId;
  targetId: ElementId;
  label?: string;
  /**
   * `flow` only: what travels over the line. Ignored on any other type.
   *
   * On a **container line** since ADR-0013 was redone, because that is where
   * it is known: an application interface that has landed shows the set its
   * refinements carry and keeps none of its own, and the reducer takes it off
   * the moment the first refinement lands. One that has not landed keeps it
   * exactly as before, so every file written until now keeps its meaning.
   */
  protocol?: string;
  /**
   * `flow` only: what the interface is built out of — a free-text note beside
   * the protocol, mirroring the element's own field. On the container line,
   * for `protocol`'s reason.
   */
  technology?: string;
  /**
   * `flow` only: the application interface this container line is part of, by
   * its relation id (ADR-0013, redone).
   *
   * **An interface lands.** The landscape draws one functional line per
   * interface; the container diagram draws where it arrives, one line per
   * landing. This field is the whole of what says the two are the same
   * interface going down and going up — nothing else is stored for it, and
   * everything a page shows about a landing is derived from it.
   *
   * The reducer holds it to its meaning: each end of the refining line is the
   * corresponding end of the refined line, or a `component` filed under it —
   * source under source, target under target — and the line it names carries
   * no `refines` of its own, so a landing is one level deep and never a
   * chain.
   */
  refines?: string;
  /**
   * The days this line is there, `yyyy-mm-dd` and inclusive (ADR-0009, and on
   * every relation type since ADR-0012 §5).
   *
   * Absent means it follows the elements it joins, which is what keeps a
   * landscape where every line needs two dates from being a landscape nobody
   * dates. The temporary lines of a hybrid phase — a sync, a façade, a double
   * write — are what these are for, and so is "the WMS supports fulfilment
   * from March".
   */
  validFrom?: string;
  validUntil?: string;
  /** Whether this line has been checked (ADR-0047). Absent: nobody has said. */
  certainty?: Certainty;
  /**
   * `flow` only: the interface runs both ways. Absent means it does not, which
   * is why nothing has to write `false` on a relation that could not be
   * bidirectional if it wanted to be.
   */
  isBidirectional?: boolean;
  /**
   * `interacts` only: how the two units work together (ADR-0036 §7). Absent
   * on any other type, and absent on an `interacts` row says nothing about
   * the mode — the row still says the two work together.
   */
  mode?: InteractionMode;
  /**
   * Per-edge presentation overrides (U4b). Each is absent-means-inherit: the
   * stroke falls back to the theme edge token, the line to solid, the path to
   * smooth-step, and the arrowheads to the `isBidirectional`-derived default.
   * Only a value the user explicitly set is present.
   */
  color?: string;
  lineStyle?: EdgeLineStyle;
  routing?: EdgeRouting;
  sourceArrowhead?: EdgeArrowhead;
  targetArrowhead?: EdgeArrowhead;
}

/**
 * One row of the model's `relations` list: two ends, a type, and — on any type
 * — the days it holds (ADR-0012 §5).
 *
 * Written as an intersection rather than restated, so a field added to a line
 * is added once and `layout/`, the file format and the interchange all keep
 * agreeing with it by construction.
 */
export type Relation = DesignConnection & { type: RelationType };

/**
 * One row of a view's membership: this element is ON it, and what that means
 * from here (ADR-0012 §6).
 *
 * Present is the whole statement — an element is on a view because this row
 * says so, not because a coordinate exists for it, which is why a view whose
 * geometry file is deleted can be laid out again from a complete list.
 */
export interface DiagramMember {
  id: ElementId;
  zone?: Layer7Zone;
  /** Which dashed group it sits in, by {@link DiagramGroup.id}; absent = open landscape. */
  group?: string;
}

/** Where one node ended up. Numbers, and the id they are about. */
export interface NodeGeometry {
  id: ElementId;
  x: number;
  y: number;
  width?: number;
  height?: number;
}

/**
 * A member and its geometry, joined — what a canvas draws and a router routes
 * against, and what every caller that needs both at once asks for
 * (`model/placement.placedNodes`). Nothing stores one.
 */
export type PlacedNode = DiagramMember & Omit<NodeGeometry, 'id'>;

/** A point in flow coordinates. */
export interface Point {
  x: number;
  y: number;
}

/** A side of a node rect a line end can be told to attach to. */
export type AttachSide = 'top' | 'right' | 'bottom' | 'left';

/**
 * What a view asks of the router for one relation: which side each end
 * attaches to, whether the line is left alone, and who drew what is stored
 * (ADR-0012 §6).
 *
 * A CONSTRAINT, not geometry — which is why it lives in the definition and the
 * waypoints live in {@link Geometry.routes}. Renaming nothing, moving nothing:
 * a review can skip the geometry file and still read what a person asked for.
 */
export interface DiagramLine {
  relationId: string;
  sourceSide?: AttachSide;
  targetSide?: AttachSide;
  pinned?: boolean;
  source?: EdgeRouteSource;
}

/**
 * Per-diagram presentation overrides for one relation: manual routing points
 * (ordered), a custom label anchor and/or the side each end attaches to.
 *
 * **Nothing stores one.** It is the two halves — a {@link DiagramLine} in the
 * definition and a {@link RouteGeometry} in the geometry — joined, because
 * every caller that reads or writes a route wants both at once;
 * `model/routes.ts` owns the join and the split. In a batch upsert, an entry
 * with no waypoints, no label position, no pin AND no fixed side deletes the
 * stored row — the one definition of "has content" is `hasRouteContent`.
 */
export interface EdgeRoute {
  /**
   * The relation this row is about. Named for the list it points into
   * (`DesignModel.relations`, ADR-0012 §5) rather than for the one kind of
   * relation that can be drawn today, which is what ADR-0012 §6's
   * `Geometry.routes` calls it.
   */
  relationId: string;
  waypoints: Point[];
  /** Custom label anchor (flow coords); absent = automatic path midpoint. */
  labelPosition?: Point;
  /**
   * The side of the SOURCE node this line leaves from, and of the TARGET node it
   * arrives at. Per diagram, like everything else on this row; absent = automatic
   * (the closest side, re-chosen whenever a node moves).
   *
   * A side is a CONSTRAINT, not geometry: the router honours it (a fixed
   * end), the renderer anchors on it, and a row that carries nothing but a
   * side stays `source: 'auto'` — routable — rather than claiming the line the
   * way a dragged bend does.
   */
  sourceSide?: AttachSide;
  targetSide?: AttachSide;
  /**
   * The user pinned this line explicitly ("Pin route"), as opposed to claiming it
   * by dragging a bend. Presence keeps a row alive that would otherwise be a
   * delete marker: a straight line with no bends and no label anchor has no
   * geometry to store, yet "leave this line alone" is still a fact worth keeping,
   * so it rides on this flag with `source: 'manual'`.
   *
   * Optional, absent means not pinned. Clearing every bend of a pinned route keeps
   * the row (the line stays straight AND stays pinned); clearing the bends of an
   * unpinned hand-drawn route deletes it, which hands the line back to the router.
   */
  pinned?: boolean;
  /**
   * Who produced this geometry. `manual` means a person placed it — a dragged
   * waypoint, an inserted bend, or a chip they moved; `auto` means the router
   * computed it.
   *
   * Optional, and **absent means `manual`**, so nothing downstream has to handle
   * a third state and a route from a client that predates provenance keeps its
   * handles. Read it through {@link routeSource} rather than comparing directly.
   *
   * The rule it carries: an automatic pass may replace an `auto` route and must
   * never replace a `manual` one. Any hand edit rewrites this to `manual` in the
   * same commit, so nudging one line claims it — and one undo gives it back.
   */
  source?: EdgeRouteSource;
}

/** See {@link EdgeRoute.source}. */
export type EdgeRouteSource = 'manual' | 'auto';

/** Resizable band sizes: height for actors/management, width for the side bands. */
export type ResizableZone = 'actors' | 'inputChannels' | 'externalSystems' | 'management';

/**
 * A dashed group on a view: an id of its own, a name and a colour (ADR-0012 §6).
 *
 * The id is what a member points at, so **renaming a group is one line** —
 * before this the name WAS the key, and changing it rewrote every placement
 * that named it as well as the rectangle. Minted from the name the first time
 * a group is made ({@link ../model/keys.claimKey}), and never rewritten after.
 *
 * A group is per diagram, so the id has only to be unique on the diagram it is
 * drawn on; it shares no namespace with elements.
 */
export interface DiagramGroup {
  id: string;
  name: string;
  /**
   * Group colour as a hex, absent-means-inherit — the same NULL-inherit contract
   * as {@link DesignElement.accentColor}. Absent draws the theme's neutral
   * domain-group tokens; set tints the dashed border, the label and a faint
   * interior wash. Presentation only: nothing reads a group's colour to decide
   * anything, so a group that loses it still groups.
   */
  color?: string;
}

/**
 * Where a dashed group's box IS: numbers, and the id of the group they are
 * about. What it is CALLED is {@link DiagramGroup}, one file over — resize it
 * and the geometry changes, rename it and the geometry does not.
 */
export interface DomainGroupRect {
  id: string;
  x: number;
  y: number;
  width: number;
  height: number;
}

/** The stored half of a route: where the line was drawn to go. */
export interface RouteGeometry {
  relationId: string;
  waypoints: Point[];
  /** Custom label anchor (flow coords); absent = automatic path midpoint. */
  labelPosition?: Point;
}

/**
 * Where a view ended up (ADR-0012 §6): numbers, and the ids they are about.
 *
 * Regenerable, deletable, and — the point of the split — meaningless on its
 * own. A diff of the definition says what changed on the drawing; a diff of
 * this says how much moved, which `model/diff.ts` reduces to a count. Nothing
 * here decides anything: what is on the view is {@link DesignDiagram.members},
 * and what the router is told to honour is {@link DesignDiagram.lines}.
 */
export interface Geometry {
  /**
   * A machine wrote this and no person has accepted it yet, so the editor lays
   * the view out once on first open (intent rule 12).
   *
   * Set by whoever WROTE the geometry — the container-diagram seed, an import —
   * and cleared by the host once the settling pass has landed. Never inferred
   * from the coordinates: a hand-built diagram and a machine-seeded one are
   * indistinguishable by shape, and the two obvious heuristics are wrong in the
   * dangerous direction. "Every node at (0,0)" fires on neither writer, since
   * both seed a real grid; "no group boxes, so it was never tidied" is also
   * true of a hand-built landscape whose author never made a domain group, and
   * would rearrange their curated board the first time they opened it.
   */
  needsLayout?: boolean;
  /**
   * Layer 7 canvas size override for larger landscapes (iteration 3). Absent =
   * the default 1680×1040 board; never smaller than the default.
   */
  canvas?: { width: number; height: number };
  zones?: Partial<Record<ResizableZone, { size: number }>>;
  nodes: NodeGeometry[];
  groups?: DomainGroupRect[];
  routes?: RouteGeometry[];
  /** A sheet: the tiles placed by hand inside their block (ADR-0048). Only the exceptions; the rest flow. */
  cells?: PosterCell[];
  /** A sheet: where its free notes and pictures are ({@link PosterSettings.items}). */
  items?: PosterItemPlace[];
}

/** The widths a sheet is laid out at: ISO 216 landscape, the window, or the wide page a poster starts on. */
export type SheetPaper = 'wide' | 'fit' | 'A4' | 'A3' | 'A2' | 'A1' | 'A0';

/** A tile placed by hand, in tiles from its block's top left, and how many columns it takes. */
export interface PosterCell {
  id: ElementId;
  col: number;
  row: number;
  span?: number;
}

/** A free note or picture on one poster: on this view only, and no fact about the model. */
export interface PosterItem {
  id: string;
  kind: 'note' | 'picture';
  /** A note's words. */
  text?: string;
  /** A picture's content address in the scope's images. */
  image?: string;
  /** What a picture shows, in words: required of one. */
  alt?: string;
}

/** Where a free item is. */
export interface PosterItemPlace {
  id: string;
  x: number;
  y: number;
  width: number;
  height: number;
}

/** A sheet's poster, where it says anything of its own (ADR-0048). */
export interface PosterSettings {
  /** How big its tiles are. Absent = `m`. */
  tile?: 's' | 'm' | 'l';
  /** How many rows its journey takes. Absent = what `business/posterLayout` works out. */
  bandRows?: 1 | 2;
  /** The free line at the foot of its print. */
  foot?: string;
  items?: PosterItem[];
}

export interface DesignDiagram {
  id: string;
  /**
   * What kind of view this is (ADR-0012 §6).
   *
   * `layer7` and `container` are drawn on a canvas and have geometry. A
   * `sheet` and a `map` are **laid out**: the business architecture on one
   * page, and functions against the applications that support them, each
   * computed from the trees and the rows. A map has no coordinates at all, and
   * neither has a sheet until somebody places a block on its poster (ADR-0048):
   * a sheet is computed unless it has a geometry, whose node ids are functions
   * and steps and not members, and a deleted geometry file gives the computed
   * sheet back. Nothing routes on either.
   *
   * A `technology` view is laid out too (ADR-0015): the applications, the
   * services they use and the platforms that deliver them, in three bands,
   * read from the rows every time. A platform's page is still not among
   * them and is not a kind: it is a report reached from the platform's own
   * card, computed on open (ADR-0013, redone). A view that is not a picture
   * is not a view — and the technology landscape is one.
   *
   * A `drawing` is neither a board nor laid out. Its content is draw.io's
   * XML ({@link DesignDiagram.drawing}), it has no geometry file, and
   * {@link DesignDiagram.geometry} stays absent.
   *
   * A `chart` and a `conway` view are laid out too (ADR-0036 §7): the
   * organisation chart — the units as a tree, the roles in each and who
   * holds them, on the view's day — and the Conway map, the units over the
   * applications they own and the interfaces between those. Both are read
   * from the units, the assignments and the rows every time, and both are
   * drawn on a day ({@link DesignDiagram.asOf}), as a board is.
   */
  kind: 'layer7' | 'container' | 'sheet' | 'map' | 'technology' | 'drawing' | 'chart' | 'conway';
  name: string;
  /**
   * Who drew it. Rendered in the exported PNG's title block, and nowhere else —
   * this is a caption on a drawing, not an ownership record.
   */
  author?: string;
  /**
   * Who it was drawn for, when that is not simply the group the project is
   * filed under. Absent = the host's answer (the group name).
   */
  client?: string;
  /**
   * The date the title block carries, as `YYYY-MM-DD`. Absent = the day it was
   * exported, which is right for a working print and wrong for a diagram that
   * goes into a dated report and gets re-exported after a typo fix.
   */
  documentDate?: string;
  /**
   * The day this diagram shows (ADR-0009).
   *
   * Absent means today, and moves with the calendar. A date means the same
   * single model as it stood then: elements drawn in the phase they were in,
   * and the temporary lines of a hybrid phase present or gone according to
   * their own windows. It is not in {@link DiagramSettings} on purpose — a
   * date control on the bar changes it, and one mechanism cannot disagree
   * with itself.
   */
  asOf?: string;
  /** Whether the exported PNG carries a title block at all. Absent = it does. */
  showTitleBlock?: boolean;
  applicationElementId?: ElementId;
  /**
   * A drawing: the element it is anchored to, the way a container view names
   * its application. Absent is a drawing of the scope itself.
   */
  elementId?: ElementId;
  /**
   * A drawing: which C4 level it shows. A label, nothing branches on it.
   * Absent says nothing.
   */
  c4Level?: C4Level;
  /**
   * A drawing's content, replaced together: the XML, the picture's content
   * address and the links worked out from the XML. One field, so one save
   * writes one key. Absent is a drawing that has not been drawn.
   *
   * `picture` is a content address as `imageName.ts` spells `ContentAddress`
   * (`sha256:` and the digest). This file imports nothing, so the field is
   * that type's underlying string.
   */
  drawing?: DrawingContent;
  /**
   * A sheet: the journey drawn across the top — the `step` at the root of the
   * tree whose phases become the header row (ADR-0012 §6). Absent draws no
   * journey band at all, which is what a sheet about areas alone is.
   */
  journeyId?: ElementId;
  /**
   * A sheet: which actors get a lane of their own under the phases, and in
   * which order (ADR-0012 §4). The common path is always the first row and is
   * never named here; a lane a step names and this list does not still gets a
   * row, after the named ones, because a step that names a lane is a fact.
   */
  lanes?: ElementId[];
  /**
   * A sheet or a map: which function roots are drawn, and in which order —
   * as the sheet's areas, or as the map's sections. Absent draws every root
   * the scope holds, in the model's own order — a page nobody has curated
   * shows everything rather than nothing.
   */
  areas?: ElementId[];
  /** A sheet: whether the stakeholder rail is drawn. Absent = it is. */
  showActors?: boolean;
  /**
   * A sheet: how many columns of the grid each area takes, by the area's id.
   * An area wider than one column lays its capabilities side by side, which
   * is how a large area stops being a long list and a page of three tall
   * columns becomes a tiled one; the areas fill the grid densely in the
   * sheet's own order (`business/grid.ts`). An area named here keeps that
   * span, one included; one not named is one column in the window and, on
   * paper, as many as bring the page under the paper's short side.
   */
  areaSpans?: Record<ElementId, number>;
  /**
   * A sheet: the number of columns the grid is laid out in. Absent fits as
   * many as the canvas has room for; a number fixes it.
   */
  columns?: number;
  /**
   * A sheet: what the page is laid out on — a sheet of paper, landscape,
   * scrolling sideways in a window narrower than it, or `fit`, the window
   * itself. Absent is A2: a business architecture is drawn for a wall, and
   * a laptop window is a viewport onto it rather than its size. The long
   * side is the width; the short side is what the areas are widened to fit
   * under, so the page comes out landscape rather than a tall column of it.
   *
   * `wide` is what a new sheet starts on (ADR-0048): a poster that fills a
   * window. Its Names reading and its picture take it as the default.
   */
  paper?: SheetPaper;
  /**
   * A sheet: the functions whose `assigned` row this poster shows at reading
   * distance (ADR-0048). A display choice, per view; the fact stays the row.
   */
  labels?: ElementId[];
  /** A sheet: what its poster says of its own. Absent says nothing. */
  poster?: PosterSettings;
  /**
   * What is ON this view (ADR-0012 §6), and what that means from here: which
   * band an element sits in, and which dashed group it belongs to.
   */
  members: DiagramMember[];
  /**
   * The dashed groups this view draws, by id (ADR-0012 §6). What they are
   * called and what colour they are; where their boxes sit is geometry, in
   * {@link Geometry.groups}.
   */
  groups?: DiagramGroup[];
  /**
   * What the router is told to honour, per relation: fixed sides, a pin, and
   * whose the stored route is. Absent = every line is the router's.
   */
  lines?: DiagramLine[];
  /**
   * Ordered aspect columns (layer7); falls back to the default five when
   * absent. An empty array is a decision, not an absence — see
   * {@link ../model/aspects.aspectConfigFor}.
   */
  aspectConfig?: AspectConfigEntry[];
  /**
   * Whether the maturity badges appear at all (layer7). Absent = they do.
   *
   * Separate from an empty `aspectConfig` on purpose: hiding the row for one
   * audience must not throw away a mapping somebody spent an afternoon on.
   */
  showAspects?: boolean;
  /**
   * Live auto-routing for this diagram: while on, any geometry or topology change
   * re-routes the board's lines, but none a person drew. Absent = on (ADR-0053): it
   * was off, and a card moved then left its lines at a slant. `false` is somebody
   * having switched it off, and stays. Read it through `routesItself`.
   *
   * Persisted per diagram rather than held in editor state, because it changes
   * behaviour every time the diagram is opened — a session-only flag would
   * silently forget it. Applies to container diagrams as well as layer7.
   */
  autoRoute?: boolean;
  /**
   * Whether the deployment boxes are drawn (container diagrams, ADR-0013):
   * the platforms this application's containers run on, as dashed groups
   * around them. Absent = they are.
   *
   * Persisted per diagram for `autoRoute`'s reason: a reader who wants the
   * plain C4 picture wants it every time they open the view, not once.
   */
  showDeployment?: boolean;
  /**
   * What the landscape's cards are tinted by (layer7, ADR-0013): the platform
   * of their roll-up, the worst lifecycle among the platforms they stand on,
   * who stands on one platform or offering (`one:<id>`, ADR-0020) — or, since
   * format 13, what the record itself says: its own phase, category, owner,
   * vendor or technology, or the status in one aspect column
   * (`aspect:<key>`). A 12 folder holds only the first three, and reads.
   * Absent = nothing, which is what every board opens as.
   *
   * Presentation and nothing else: no geometry, no rows, and the bands are
   * derived on every render from the rows themselves (`model/overlay.ts`).
   */
  colourBy?:
    | 'platform' | 'technologyLifecycle'
    | 'lifecycle' | 'category' | 'owner' | 'vendor' | 'technology'
    // A business sheet's own questions (`business/lens`), kept with it by *Keep with the view*.
    | 'coveredBy' | 'who' | 'domains' | 'retiring'
    | `one:${string}` | `aspect:${string}`;
  /**
   * Where it all ended up. A separate file, and a separate question (§6).
   *
   * Required for a board and for a laid-out view. Absent on a drawing, which
   * is not laid out and has no geometry file.
   */
  geometry?: Geometry;
}

/** Which C4 level a drawing says it shows. A label; nothing branches on it. */
export type C4Level = 'context' | 'container' | 'component';

/**
 * One shape in a drawing that points at an element, and where that shape sits
 * in the picture: model coordinates, ancestors summed.
 */
export interface DrawingLink {
  shapeId: string;
  elementId: ElementId;
  area: { x: number; y: number; width: number; height: number };
}

/**
 * What a drawing keeps, as one value: the XML, the picture and the links.
 * Replacing it replaces the three together.
 */
export interface DrawingContent {
  xml: string;
  /**
   * The picture's content address (`sha256:` and the digest), the same
   * spelling as `ContentAddress` in `imageName.ts`. Absent: not drawn yet.
   */
  picture?: string;
  links: readonly DrawingLink[];
}

/**
 * A diagram's own settings, as the settings dialog hands them over: the whole
 * answer each time, not a patch. An absent field means "unset" — the host
 * should let it fall back rather than keeping a previous value.
 */
export interface DiagramSettings {
  name: string;
  author?: string;
  client?: string;
  documentDate?: string;
  showTitleBlock?: boolean;
  aspectConfig?: AspectConfigEntry[];
  showAspects?: boolean;
}

export interface DesignModel {
  /**
   * What this scope's document is called — and, since ADR-0012 §1, what the
   * scope is called: one name per scope, written into its `scope.json`.
   *
   * The organisation's name used to ride here too, as `customerName`, on every
   * project in a group; it is the root scope's `name` now, and
   * `projects/scopeLabel.ts` is what walks up the tree for it.
   */
  name: string;
  diagrams: DesignDiagram[];
  elements: DesignElement[];
  /**
   * Every row that joins two elements, of whatever type (ADR-0012 §5). The
   * file still calls the flows among them `connections`, and does so until
   * format 4 — `adapters/folder/format/folderFormat.ts` is where the two names meet.
   */
  relations: Relation[];
}

/**
 * An entry from the shared uploaded logo library (intent rule 9). The host
 * supplies the URL; the package renders it in an `img` and never fetches or
 * inlines it — an uploaded SVG inlined into the DOM could carry a script.
 */
export interface UploadedLogo {
  key: string;
  label: string;
  url: string;
}

/**
 * A picture a document holds (ADR-0009).
 *
 * Addressed by its file name and nothing else — `images/<file>` in the project
 * folder, `![](../images/<file>)` in the markdown — so the reference means the
 * same thing to this app and to every other markdown reader. See
 * {@link ./documentImage}.
 */
export interface DocumentImage {
  /** The name inside `images/`, extension included. Unique in a project. */
  file: string;
  /** The bytes, as a data URL. The app never fetches one over the network. */
  url: string;
}

/** Axis-aligned rectangle in flow coordinates. */
export interface Rect {
  x: number;
  y: number;
  width: number;
  height: number;
}

