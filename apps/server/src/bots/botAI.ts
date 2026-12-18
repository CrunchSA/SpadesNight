import {
  ALL_SUITS,
  canClaimEuchreTricks,
  canClaimSpadesTricks,
  Card,
  EuchreAction,
  EuchreState,
  getEffectiveSuit,
  getEuchreCardStrength,
  getLegalEuchreCards,
  getLegalSpadesBids,
  getLegalSpadesCards,
  getPartnerSeat,
  getSameColorSuit,
  getSeatTeam,
  PlayedCard,
  RANK_VALUE,
  SeatIndex,
  SpadesAction,
  SpadesState,
  Suit,
} from '@spades-night/shared';

function getSpadesCardStrength(card: Card, leadSuit: Suit): number {
  if (card.suit === 'spades') {
    return 100 + RANK_VALUE[card.rank];
  }
  if (card.suit === leadSuit) {
    return 40 + RANK_VALUE[card.rank];
  }
  return RANK_VALUE[card.rank];
}

function getCurrentSpadesTrickWinner(trick: PlayedCard[]): {
  seat: SeatIndex;
  strength: number;
} {
  const leadSuit = trick[0].card.suit;
  let best = trick[0];
  let bestStrength = getSpadesCardStrength(best.card, leadSuit);
  for (let i = 1; i < trick.length; i++) {
    const s = getSpadesCardStrength(trick[i].card, leadSuit);
    if (s > bestStrength) {
      bestStrength = s;
      best = trick[i];
    }
  }
  return { seat: best.seat, strength: bestStrength };
}

function shouldBidNil(hand: Card[]): boolean {
  const spades = hand.filter((c) => c.suit === 'spades');
  const hasHighSpade = spades.some((c) => RANK_VALUE[c.rank] >= 11); // J, Q, K, A
  if (hasHighSpade || spades.length > 3) return false;

  for (const suit of ALL_SUITS) {
    if (suit === 'spades') continue;
    const cards = hand.filter((c) => c.suit === suit);
    const hasAceOrKing = cards.some((c) => c.rank === 'A' || c.rank === 'K');
    const lowCards = cards.filter((c) => RANK_VALUE[c.rank] <= 8).length;
    if (hasAceOrKing && lowCards < 2) return false;
  }
  return true;
}

export function chooseSpadesBotAction(
  state: SpadesState,
  seat: SeatIndex
): SpadesAction {
  const partner = getPartnerSeat(seat);
  const myTeam = getSeatTeam(seat);

  if (state.phase === 'BIDDING') {
    const legalBids = getLegalSpadesBids(state, seat);
    if (legalBids.length === 1) {
      return { type: 'PLACE_BID', seat, bid: legalBids[0] };
    }

    const hand = state.hands[seat];
    const partnerBid = state.bids[partner];

    // Consider Nil if partner hasn't already bid Nil and hand is very weak
    if (partnerBid !== 0 && legalBids.includes(0) && shouldBidNil(hand)) {
      return { type: 'PLACE_BID', seat, bid: 0 };
    }

    let estimated = 0;
    const spades = hand.filter((c) => c.suit === 'spades');
    for (const c of spades) {
      if (c.rank === 'A') estimated += 1.0;
      else if (c.rank === 'K') estimated += 0.9;
      else if (c.rank === 'Q') estimated += spades.length >= 2 ? 0.75 : 0.4;
      else if (c.rank === 'J') estimated += spades.length >= 3 ? 0.45 : 0.15;
    }
    if (spades.length > 3) {
      estimated += (spades.length - 3) * 0.65;
    }

    for (const suit of ALL_SUITS) {
      if (suit === 'spades') continue;
      const cards = hand.filter((c) => c.suit === suit);
      if (cards.length === 0 && spades.length >= 3) {
        estimated += 0.6;
        continue;
      }
      if (cards.length === 1 && spades.length >= 3) {
        estimated += 0.35;
      }
      for (const c of cards) {
        if (c.rank === 'A') estimated += cards.length <= 4 ? 0.95 : 0.65;
        else if (c.rank === 'K' && cards.length >= 2) estimated += 0.75;
        else if (c.rank === 'Q' && cards.length >= 3) estimated += 0.35;
      }
    }

    // Cover partner's Nil aggressively
    if (partnerBid === 0) {
      estimated += 0.8;
    }
    // Slight bid bump when team is close to bag penalty
    if (state.bags[myTeam] >= state.rules.bagLimit - 2) {
      estimated += 0.4;
    }

    const rounded = Math.max(1, Math.min(13, Math.round(estimated)));
    const chosen = legalBids.includes(rounded) ? rounded : legalBids[0];
    return { type: 'PLACE_BID', seat, bid: chosen };
  }

  if (state.phase === 'PLAYING') {
    const legal = getLegalSpadesCards(state, seat);
    const myBid = state.bids[seat] ?? 0;
    const partnerBid = state.bids[partner] ?? 0;
    const iAmNil = myBid === 0;
    const partnerIsNil = partnerBid === 0;

    if (!iAmNil && canClaimSpadesTricks(state, seat)) {
      return { type: 'CLAIM_REMAINING', seat };
    }

    // 1. Nil player: avoid winning at all costs
    if (iAmNil) {
      if (state.currentTrick.length === 0) {
        // Lead lowest card from shortest non-spade suit
        const nonSpades = legal.filter((c) => c.suit !== 'spades');
        const pool = nonSpades.length > 0 ? nonSpades : legal;
        const suitCounts = new Map<Suit, number>();
        for (const c of pool) {
          suitCounts.set(c.suit, (suitCounts.get(c.suit) ?? 0) + 1);
        }
        const best = [...pool].sort((a, b) => {
          const rankDiff = RANK_VALUE[a.rank] - RANK_VALUE[b.rank];
          if (rankDiff !== 0) return rankDiff;
          return (suitCounts.get(a.suit) ?? 0) - (suitCounts.get(b.suit) ?? 0);
        })[0];
        return { type: 'PLAY_CARD', seat, card: best };
      }

      const leadSuit = state.currentTrick[0].card.suit;
      const { strength: winStrength } = getCurrentSpadesTrickWinner(
        state.currentTrick
      );
      const losing = legal
        .filter((c) => getSpadesCardStrength(c, leadSuit) < winStrength)
        .sort(
          (a, b) =>
            getSpadesCardStrength(b, leadSuit) -
            getSpadesCardStrength(a, leadSuit)
        );
      if (losing.length > 0) {
        // Dump highest safe losing card
        return { type: 'PLAY_CARD', seat, card: losing[0] };
      }
      // Forced to potentially win: play lowest possible card
      const lowest = [...legal].sort(
        (a, b) =>
          getSpadesCardStrength(a, leadSuit) -
          getSpadesCardStrength(b, leadSuit)
      )[0];
      return { type: 'PLAY_CARD', seat, card: lowest };
    }

    // 2. Leading a trick
    if (state.currentTrick.length === 0) {
      // Cash off-suit Aces first
      const offAces = legal.filter(
        (c) => c.suit !== 'spades' && c.rank === 'A'
      );
      if (offAces.length > 0) {
        return { type: 'PLAY_CARD', seat, card: offAces[0] };
      }

      // If covering partner's Nil and we hold Ace of Spades, pull trumps
      if (partnerIsNil) {
        const spadeAce = legal.find(
          (c) => c.suit === 'spades' && c.rank === 'A'
        );
        if (spadeAce) {
          return { type: 'PLAY_CARD', seat, card: spadeAce };
        }
      }

      // Otherwise lead highest non-spade winner (K if we also have Q, etc.) or low from short suit
      const nonSpades = legal.filter((c) => c.suit !== 'spades');
      const pool = nonSpades.length > 0 ? nonSpades : legal;
      const sortedLow = [...pool].sort(
        (a, b) => RANK_VALUE[a.rank] - RANK_VALUE[b.rank]
      );
      return { type: 'PLAY_CARD', seat, card: sortedLow[0] };
    }

    // 3. Following in a trick
    const leadSuit = state.currentTrick[0].card.suit;
    const { seat: winSeat, strength: winStrength } =
      getCurrentSpadesTrickWinner(state.currentTrick);
    const partnerWinning = winSeat === partner;

    const teamBid =
      (myBid > 0 ? myBid : 0) + (partnerBid > 0 ? partnerBid : 0);
    const teamTricks =
      (myBid > 0 ? state.tricksTaken[seat] : 0) +
      (partnerBid > 0 ? state.tricksTaken[partner] : 0);
    const teamNeedsTricks = teamTricks < teamBid;

    const sortedAsc = [...legal].sort(
      (a, b) =>
        getSpadesCardStrength(a, leadSuit) - getSpadesCardStrength(b, leadSuit)
    );

    // Protect Nil partner: overtake if partner is winning or if opponents might duck
    if (partnerIsNil && partnerWinning) {
      const beating = sortedAsc.filter(
        (c) => getSpadesCardStrength(c, leadSuit) > winStrength
      );
      if (beating.length > 0) {
        return { type: 'PLAY_CARD', seat, card: beating[0] };
      }
    }

    // Duck if partner is already winning (and not Nil) or if team already made bid
    if ((partnerWinning && !partnerIsNil) || (!teamNeedsTricks && !partnerIsNil)) {
      return { type: 'PLAY_CARD', seat, card: sortedAsc[0] };
    }

    // Otherwise try to win as cheaply as possible
    const beating = sortedAsc.filter(
      (c) => getSpadesCardStrength(c, leadSuit) > winStrength
    );
    if (beating.length > 0) {
      return { type: 'PLAY_CARD', seat, card: beating[0] };
    }

    // Cannot win: throw lowest card
    return { type: 'PLAY_CARD', seat, card: sortedAsc[0] };
  }

  throw new Error(`Spades bot cannot act in phase ${state.phase}`);
}

function evaluateEuchreHand(
  hand: Card[],
  trumpSuit: Suit,
  isDealerPickingUp = false,
  turnedUpCard?: Card
): { score: number; goAlone: boolean } {
  const effectiveHand =
    isDealerPickingUp && turnedUpCard ? [...hand, turnedUpCard] : hand;

  let score = 0;
  let trumpCount = 0;
  let hasRight = false;
  let hasLeft = false;
  let offAces = 0;
  const offSuits = new Set<Suit>();

  for (const c of effectiveHand) {
    const eff = getEffectiveSuit(c, trumpSuit);
    if (eff === trumpSuit) {
      trumpCount++;
      if (c.rank === 'J' && c.suit === trumpSuit) {
        hasRight = true;
        score += 3.0;
      } else if (c.rank === 'J' && c.suit === getSameColorSuit(trumpSuit)) {
        hasLeft = true;
        score += 2.4;
      } else if (c.rank === 'A') {
        score += 1.8;
      } else if (c.rank === 'K') {
        score += 1.3;
      } else {
        score += 0.9;
      }
    } else {
      offSuits.add(eff);
      if (c.rank === 'A') {
        offAces++;
        score += 1.3;
      } else if (c.rank === 'K') {
        score += 0.4;
      }
    }
  }

  // Void bonus when holding trumps
  if (trumpCount >= 2) {
    const voids = 3 - offSuits.size;
    score += Math.max(0, voids) * 0.7;
  }

  const goAlone =
    (hasRight && hasLeft && trumpCount >= 3 && (offAces >= 1 || trumpCount >= 4)) ||
    (hasRight && trumpCount >= 4 && offAces >= 1);

  return { score, goAlone };
}

function getCurrentEuchreTrickWinner(
  trick: PlayedCard[],
  trumpSuit: Suit
): { seat: SeatIndex; strength: number } {
  const leadSuit = getEffectiveSuit(trick[0].card, trumpSuit);
  let best = trick[0];
  let bestStrength = getEuchreCardStrength(best.card, trumpSuit, leadSuit);
  for (let i = 1; i < trick.length; i++) {
    const s = getEuchreCardStrength(trick[i].card, trumpSuit, leadSuit);
    if (s > bestStrength) {
      bestStrength = s;
      best = trick[i];
    }
  }
  return { seat: best.seat, strength: bestStrength };
}

export function chooseEuchreBotAction(
  state: EuchreState,
  seat: SeatIndex
): EuchreAction {
  const partner = getPartnerSeat(seat);

  if (state.phase === 'CALL_TRUMP_R1') {
    const isDealer = seat === state.dealer;
    const isPartnerDealer = partner === state.dealer;
    const { score, goAlone } = evaluateEuchreHand(
      state.hands[seat],
      state.turnedUpCard.suit,
      isDealer,
      state.turnedUpCard
    );

    // Position-aware threshold: dealer/partner more willing, opponents cautious if turnedUp is Jack
    let threshold = isDealer ? 5.2 : isPartnerDealer ? 5.6 : 6.1;
    if (!isDealer && !isPartnerDealer && state.turnedUpCard.rank === 'J') {
      threshold += 1.0;
    }

    if (score >= threshold) {
      return {
        type: 'ORDER_UP',
        seat,
        alone: state.rules.allowGoingAlone && goAlone,
      };
    }
    return { type: 'PASS_TRUMP', seat };
  }

  if (state.phase === 'DEALER_DISCARD') {
    const trumpSuit = state.trumpSuit!;
    const hand = state.hands[seat];
    const nonTrump = hand.filter(
      (c) => getEffectiveSuit(c, trumpSuit) !== trumpSuit
    );
    const pool = nonTrump.length > 0 ? nonTrump : hand;

    // Prefer creating a void by discarding a low singleton off-suit card
    const suitCounts = new Map<Suit, number>();
    for (const c of pool) {
      suitCounts.set(c.suit, (suitCounts.get(c.suit) ?? 0) + 1);
    }

    const discard = [...pool].sort((a, b) => {
      // Never discard an off-suit Ace before other cards
      if (a.rank === 'A' && b.rank !== 'A') return 1;
      if (b.rank === 'A' && a.rank !== 'A') return -1;
      const aSingleton = (suitCounts.get(a.suit) ?? 0) === 1 ? 0 : 1;
      const bSingleton = (suitCounts.get(b.suit) ?? 0) === 1 ? 0 : 1;
      if (aSingleton !== bSingleton) return aSingleton - bSingleton;
      return RANK_VALUE[a.rank] - RANK_VALUE[b.rank];
    })[0];

    return { type: 'DEALER_DISCARD', seat, card: discard };
  }

  if (state.phase === 'CALL_TRUMP_R2') {
    const availableSuits = ALL_SUITS.filter((s) => s !== state.turnedDownSuit);
    const nextSuit = getSameColorSuit(state.turnedDownSuit);

    const ranked = availableSuits
      .map((suit) => {
        const evalRes = evaluateEuchreHand(state.hands[seat], suit);
        const nextBonus = suit === nextSuit ? 0.5 : 0;
        return {
          suit,
          score: evalRes.score + nextBonus,
          goAlone: evalRes.goAlone,
        };
      })
      .sort((a, b) => b.score - a.score);

    const best = ranked[0];
    if (
      best.score >= 5.5 ||
      (state.rules.stickTheDealer && seat === state.dealer)
    ) {
      return {
        type: 'CALL_TRUMP',
        seat,
        suit: best.suit,
        alone: state.rules.allowGoingAlone && best.goAlone,
      };
    }
    return { type: 'PASS_TRUMP', seat };
  }

  if (state.phase === 'PLAYING') {
    if (canClaimEuchreTricks(state, seat)) {
      return { type: 'CLAIM_REMAINING', seat };
    }
    const trumpSuit = state.trumpSuit!;
    const legal = getLegalEuchreCards(state, seat);

    // Leading
    if (state.currentTrick.length === 0) {
      const weAreMakers = state.makerTeam === getSeatTeam(seat);
      const rightBower = legal.find(
        (c) => c.rank === 'J' && c.suit === trumpSuit
      );
      if (weAreMakers && rightBower) {
        return { type: 'PLAY_CARD', seat, card: rightBower };
      }

      // Cash off-suit Aces
      const offAces = legal.filter(
        (c) => getEffectiveSuit(c, trumpSuit) !== trumpSuit && c.rank === 'A'
      );
      if (offAces.length > 0) {
        return { type: 'PLAY_CARD', seat, card: offAces[0] };
      }

      // Otherwise lead lowest non-trump (or lowest legal)
      const nonTrump = legal.filter(
        (c) => getEffectiveSuit(c, trumpSuit) !== trumpSuit
      );
      const pool = nonTrump.length > 0 ? nonTrump : legal;
      const sorted = [...pool].sort(
        (a, b) => RANK_VALUE[a.rank] - RANK_VALUE[b.rank]
      );
      return { type: 'PLAY_CARD', seat, card: sorted[0] };
    }

    // Following
    const leadSuit = getEffectiveSuit(state.currentTrick[0].card, trumpSuit);
    const { seat: winSeat, strength: winStrength } =
      getCurrentEuchreTrickWinner(state.currentTrick, trumpSuit);
    const partnerWinning = winSeat === partner;

    const sortedAsc = [...legal].sort(
      (a, b) =>
        getEuchreCardStrength(a, trumpSuit, leadSuit) -
        getEuchreCardStrength(b, trumpSuit, leadSuit)
    );

    if (partnerWinning) {
      return { type: 'PLAY_CARD', seat, card: sortedAsc[0] };
    }

    const beating = sortedAsc.filter(
      (c) => getEuchreCardStrength(c, trumpSuit, leadSuit) > winStrength
    );
    if (beating.length > 0) {
      return { type: 'PLAY_CARD', seat, card: beating[0] };
    }

    return { type: 'PLAY_CARD', seat, card: sortedAsc[0] };
  }

  throw new Error(`Euchre bot cannot act in phase ${state.phase}`);
}
