import { describe, expect, it, beforeEach } from "vitest";

const accounts = simnet.getAccounts();
const deployer = accounts.get("deployer")!;
const artist = accounts.get("wallet_1")!;
const investor1 = accounts.get("wallet_2")!;
const investor2 = accounts.get("wallet_3")!;

describe("Fractional Music Rights Marketplace", () => {
  beforeEach(() => {
    // Initialize time to a reasonable Unix timestamp (Jan 1, 2024)
    simnet.callPublicFn(
      "fractional_music_rights",
      "increment-time",
      [Cl.uint(1704067200)],
      deployer
    );
  });

  describe("Song Tokenization", () => {
    it("should successfully tokenize a song with fractional shares", () => {
      const { result } = simnet.callPublicFn(
        "fractional_music_rights",
        "tokenize-song",
        [
          Cl.stringAscii("Midnight Dreams"),
          Cl.stringAscii("The Dreamers"),
          Cl.stringAscii("USRC12345678"),
          Cl.uint(10000), // 10,000 total shares
          Cl.uint(1), // rights-master
          Cl.list([
            Cl.tuple({
              recipient: Cl.principal(artist),
              percentage: Cl.uint(100)
            })
          ]),
          Cl.stringAscii("ipfs://QmSongMetadata123")
        ],
        artist
      );

      expect(result).toBeOk(Cl.uint(1)); // song-id
    });

    it("should reject invalid royalty split (not equal to 100%)", () => {
      const { result } = simnet.callPublicFn(
        "fractional_music_rights",
        "tokenize-song",
        [
          Cl.stringAscii("Invalid Song"),
          Cl.stringAscii("Test Artist"),
          Cl.stringAscii("USRC99999999"),
          Cl.uint(10000),
          Cl.uint(1),
          Cl.list([
            Cl.tuple({
              recipient: Cl.principal(artist),
              percentage: Cl.uint(80) // Only 80%, should be 100%
            })
          ]),
          Cl.stringAscii("ipfs://invalid")
        ],
        artist
      );

      expect(result).toBeErr(Cl.uint(112)); // err-invalid-split
    });

    it("should reject tokenization with zero shares", () => {
      const { result } = simnet.callPublicFn(
        "fractional_music_rights",
        "tokenize-song",
        [
          Cl.stringAscii("Zero Shares"),
          Cl.stringAscii("Test Artist"),
          Cl.stringAscii("USRC00000000"),
          Cl.uint(0), // Zero shares - invalid!
          Cl.uint(1),
          Cl.list([
            Cl.tuple({
              recipient: Cl.principal(artist),
              percentage: Cl.uint(100)
            })
          ]),
          Cl.stringAscii("ipfs://test")
        ],
        artist
      );

      expect(result).toBeErr(Cl.uint(103)); // err-invalid-amount
    });

    it("should mint shares to creator", () => {
      // Tokenize song
      simnet.callPublicFn(
        "fractional_music_rights",
        "tokenize-song",
        [
          Cl.stringAscii("Test Song"),
          Cl.stringAscii("Test Artist"),
          Cl.stringAscii("USRC11111111"),
          Cl.uint(10000),
          Cl.uint(1),
          Cl.list([
            Cl.tuple({
              recipient: Cl.principal(artist),
              percentage: Cl.uint(100)
            })
          ]),
          Cl.stringAscii("ipfs://test")
        ],
        artist
      );

      // Check creator's share balance
      const { result } = simnet.callReadOnlyFn(
        "fractional_music_rights",
        "get-share-balance",
        [Cl.uint(1), Cl.principal(artist)],
        artist
      );

      expect(result).toStrictEqual(Cl.tuple({ shares: Cl.uint(10000) }));
    });
  });

  describe("Song Information", () => {
    beforeEach(() => {
      simnet.callPublicFn(
        "fractional_music_rights",
        "tokenize-song",
        [
          Cl.stringAscii("Blockchain Beats"),
          Cl.stringAscii("Crypto Crew"),
          Cl.stringAscii("USRC22222222"),
          Cl.uint(5000),
          Cl.uint(2), // rights-publishing
          Cl.list([
            Cl.tuple({
              recipient: Cl.principal(artist),
              percentage: Cl.uint(100)
            })
          ]),
          Cl.stringAscii("ipfs://blockchain-beats")
        ],
        artist
      );
    });

    it("should retrieve complete song information", () => {
      const { result } = simnet.callReadOnlyFn(
        "fractional_music_rights",
        "get-song",
        [Cl.uint(1)],
        artist
      );

      expect(result).toBeSome(
        Cl.tuple({
          creator: Cl.principal(artist),
          title: Cl.stringAscii("Blockchain Beats"),
          artist: Cl.stringAscii("Crypto Crew"),
          isrc: Cl.stringAscii("USRC22222222"),
          "total-shares": Cl.uint(5000),
          "shares-sold": Cl.uint(0),
          "rights-type": Cl.uint(2),
          "royalty-split": Cl.list([
            Cl.tuple({
              recipient: Cl.principal(artist),
              percentage: Cl.uint(100)
            })
          ]),
          "metadata-uri": Cl.stringAscii("ipfs://blockchain-beats"),
          "created-at": Cl.uint(1704067200),
          "total-revenue": Cl.uint(0),
          active: Cl.bool(true)
        })
      );
    });

    it("should update song metadata", () => {
      const { result } = simnet.callPublicFn(
        "fractional_music_rights",
        "update-song-metadata",
        [
          Cl.uint(1),
          Cl.stringAscii("ipfs://new-metadata-uri")
        ],
        artist
      );

      expect(result).toBeOk(Cl.bool(true));
    });

    it("should prevent non-creator from updating metadata", () => {
      const { result } = simnet.callPublicFn(
        "fractional_music_rights",
        "update-song-metadata",
        [
          Cl.uint(1),
          Cl.stringAscii("ipfs://unauthorized")
        ],
        investor1 // Not the creator
      );

      expect(result).toBeErr(Cl.uint(102)); // err-unauthorized
    });
  });

  describe("Share Trading", () => {
    beforeEach(() => {
      // Tokenize song
      simnet.callPublicFn(
        "fractional_music_rights",
        "tokenize-song",
        [
          Cl.stringAscii("Trading Song"),
          Cl.stringAscii("Trade Artist"),
          Cl.stringAscii("USRC33333333"),
          Cl.uint(10000),
          Cl.uint(1),
          Cl.list([
            Cl.tuple({
              recipient: Cl.principal(artist),
              percentage: Cl.uint(100)
            })
          ]),
          Cl.stringAscii("ipfs://trading")
        ],
        artist
      );
    });

    it("should successfully list shares for sale", () => {
      const { result } = simnet.callPublicFn(
        "fractional_music_rights",
        "list-shares-for-sale",
        [
          Cl.uint(1), // song-id
          Cl.uint(1000), // shares amount
          Cl.uint(100000), // price per share (0.1 STX in microSTX)
          Cl.uint(86400) // 1 day expiration
        ],
        artist
      );

      expect(result).toBeOk(Cl.uint(1)); // trade-id
    });

    it("should reject listing more shares than owned", () => {
      const { result } = simnet.callPublicFn(
        "fractional_music_rights",
        "list-shares-for-sale",
        [
          Cl.uint(1),
          Cl.uint(20000), // More than 10,000 total shares
          Cl.uint(100000),
          Cl.uint(86400)
        ],
        artist
      );

      expect(result).toBeErr(Cl.uint(107)); // err-insufficient-shares
    });

    it("should successfully buy shares from listing", () => {
      // First, artist lists shares
      simnet.callPublicFn(
        "fractional_music_rights",
        "list-shares-for-sale",
        [
          Cl.uint(1),
          Cl.uint(1000),
          Cl.uint(100000), // 0.1 STX per share
          Cl.uint(86400)
        ],
        artist
      );

      // Investor1 buys the shares
      const { result } = simnet.callPublicFn(
        "fractional_music_rights",
        "buy-shares",
        [Cl.uint(1)], // trade-id
        investor1
      );

      expect(result).toBeOk(Cl.bool(true));
    });

    it("should transfer shares correctly after purchase", () => {
      // List and buy shares
      simnet.callPublicFn(
        "fractional_music_rights",
        "list-shares-for-sale",
        [Cl.uint(1), Cl.uint(1000), Cl.uint(100000), Cl.uint(86400)],
        artist
      );

      simnet.callPublicFn(
        "fractional_music_rights",
        "buy-shares",
        [Cl.uint(1)],
        investor1
      );

      // Check investor1's balance
      const { result: investor1Balance } = simnet.callReadOnlyFn(
        "fractional_music_rights",
        "get-share-balance",
        [Cl.uint(1), Cl.principal(investor1)],
        investor1
      );

      expect(investor1Balance).toStrictEqual(Cl.tuple({ shares: Cl.uint(1000) }));

      // Check artist's remaining balance
      const { result: artistBalance } = simnet.callReadOnlyFn(
        "fractional_music_rights",
        "get-share-balance",
        [Cl.uint(1), Cl.principal(artist)],
        artist
      );

      expect(artistBalance).toStrictEqual(Cl.tuple({ shares: Cl.uint(9000) }));
    });

    it("should prevent self-trading", () => {
      // Artist lists shares
      simnet.callPublicFn(
        "fractional_music_rights",
        "list-shares-for-sale",
        [Cl.uint(1), Cl.uint(1000), Cl.uint(100000), Cl.uint(86400)],
        artist
      );

      // Artist tries to buy their own shares
      const { result } = simnet.callPublicFn(
        "fractional_music_rights",
        "buy-shares",
        [Cl.uint(1)],
        artist // Same as seller
      );

      expect(result).toBeErr(Cl.uint(110)); // err-self-trade
    });

    it("should cancel a listing", () => {
      // List shares
      simnet.callPublicFn(
        "fractional_music_rights",
        "list-shares-for-sale",
        [Cl.uint(1), Cl.uint(1000), Cl.uint(100000), Cl.uint(86400)],
        artist
      );

      // Cancel listing
      const { result } = simnet.callPublicFn(
        "fractional_music_rights",
        "cancel-listing",
        [Cl.uint(1)],
        artist
      );

      expect(result).toBeOk(Cl.bool(true));
    });

    it("should reject expired trade", () => {
      // List shares with short expiration
      simnet.callPublicFn(
        "fractional_music_rights",
        "list-shares-for-sale",
        [Cl.uint(1), Cl.uint(1000), Cl.uint(100000), Cl.uint(3600)], // 1 hour
        artist
      );

      // Fast forward time past expiration
      simnet.callPublicFn(
        "fractional_music_rights",
        "increment-time",
        [Cl.uint(7200)], // 2 hours
        deployer
      );

      // Try to buy expired listing
      const { result } = simnet.callPublicFn(
        "fractional_music_rights",
        "buy-shares",
        [Cl.uint(1)],
        investor1
      );

      expect(result).toBeErr(Cl.uint(106)); // err-trade-expired
    });
  });

  describe("Revenue Distribution", () => {
    beforeEach(() => {
      // Setup: Tokenize song and sell some shares
      simnet.callPublicFn(
        "fractional_music_rights",
        "tokenize-song",
        [
          Cl.stringAscii("Revenue Song"),
          Cl.stringAscii("Revenue Artist"),
          Cl.stringAscii("USRC44444444"),
          Cl.uint(10000),
          Cl.uint(1),
          Cl.list([
            Cl.tuple({
              recipient: Cl.principal(artist),
              percentage: Cl.uint(100)
            })
          ]),
          Cl.stringAscii("ipfs://revenue")
        ],
        artist
      );

      // Artist sells shares to investor1
      simnet.callPublicFn(
        "fractional_music_rights",
        "list-shares-for-sale",
        [Cl.uint(1), Cl.uint(3000), Cl.uint(100000), Cl.uint(86400)],
        artist
      );

      simnet.callPublicFn(
        "fractional_music_rights",
        "buy-shares",
        [Cl.uint(1)],
        investor1
      );
    });

    it("should successfully distribute revenue", () => {
      const { result } = simnet.callPublicFn(
        "fractional_music_rights",
        "distribute-revenue",
        [
          Cl.uint(1), // song-id
          Cl.uint(10000000), // 10 STX total revenue
          Cl.stringAscii("Streaming")
        ],
        artist
      );

      expect(result).toBeOk(Cl.uint(1)); // distribution-id
    });

    it("should calculate correct claimable amount", () => {
      // Distribute revenue
      simnet.callPublicFn(
        "fractional_music_rights",
        "distribute-revenue",
        [
          Cl.uint(1),
          Cl.uint(10000000), // 10 STX
          Cl.stringAscii("Streaming")
        ],
        artist
      );

      // Check investor1's claimable amount
      // investor1 owns 3000/10000 shares = 30%
      // 30% of 10 STX = 3 STX = 3,000,000 microSTX
      const { result } = simnet.callReadOnlyFn(
        "fractional_music_rights",
        "get-claimable-amount",
        [
          Cl.uint(1), // distribution-id
          Cl.principal(investor1)
        ],
        investor1
      );

      expect(result).toBe(Cl.uint(3000000)); // 3 STX
    });

    it("should successfully claim distribution", () => {
      // Distribute revenue
      simnet.callPublicFn(
        "fractional_music_rights",
        "distribute-revenue",
        [Cl.uint(1), Cl.uint(10000000), Cl.stringAscii("Streaming")],
        artist
      );

      // Investor1 claims their share
      const { result } = simnet.callPublicFn(
        "fractional_music_rights",
        "claim-distribution",
        [Cl.uint(1)],
        investor1
      );

      expect(result).toBeOk(Cl.uint(3000000)); // Amount claimed
    });

    it("should prevent double claiming", () => {
      // Distribute and claim
      simnet.callPublicFn(
        "fractional_music_rights",
        "distribute-revenue",
        [Cl.uint(1), Cl.uint(10000000), Cl.stringAscii("Streaming")],
        artist
      );

      simnet.callPublicFn(
        "fractional_music_rights",
        "claim-distribution",
        [Cl.uint(1)],
        investor1
      );

      // Try to claim again
      const { result } = simnet.callPublicFn(
        "fractional_music_rights",
        "claim-distribution",
        [Cl.uint(1)],
        investor1
      );

      expect(result).toBeErr(Cl.uint(108)); // err-already-exists
    });

    it("should record distribution claim", () => {
      // Distribute and claim
      simnet.callPublicFn(
        "fractional_music_rights",
        "distribute-revenue",
        [Cl.uint(1), Cl.uint(10000000), Cl.stringAscii("Streaming")],
        artist
      );

      simnet.callPublicFn(
        "fractional_music_rights",
        "claim-distribution",
        [Cl.uint(1)],
        investor1
      );

      // Check claim record
      const { result } = simnet.callReadOnlyFn(
        "fractional_music_rights",
        "get-distribution-claim",
        [
          Cl.uint(1),
          Cl.principal(investor1)
        ],
        investor1
      );

      expect(result).toBeSome(
        Cl.tuple({
          "amount-claimed": Cl.uint(3000000),
          "claimed-at": Cl.uint(1704067200)
        })
      );
    });
  });

  describe("Share Transfer", () => {
    beforeEach(() => {
      simnet.callPublicFn(
        "fractional_music_rights",
        "tokenize-song",
        [
          Cl.stringAscii("Transfer Song"),
          Cl.stringAscii("Transfer Artist"),
          Cl.stringAscii("USRC55555555"),
          Cl.uint(10000),
          Cl.uint(1),
          Cl.list([
            Cl.tuple({
              recipient: Cl.principal(artist),
              percentage: Cl.uint(100)
            })
          ]),
          Cl.stringAscii("ipfs://transfer")
        ],
        artist
      );
    });

    it("should transfer shares directly between users", () => {
      const { result } = simnet.callPublicFn(
        "fractional_music_rights",
        "transfer-shares-to",
        [
          Cl.uint(1),
          Cl.principal(investor1),
          Cl.uint(2000)
        ],
        artist
      );

      expect(result).toBeOk(Cl.bool(true));
    });

    it("should update balances after direct transfer", () => {
      // Transfer shares
      simnet.callPublicFn(
        "fractional_music_rights",
        "transfer-shares-to",
        [Cl.uint(1), Cl.principal(investor1), Cl.uint(2000)],
        artist
      );

      // Check recipient balance
      const { result: recipientBalance } = simnet.callReadOnlyFn(
        "fractional_music_rights",
        "get-share-balance",
        [Cl.uint(1), Cl.principal(investor1)],
        investor1
      );

      expect(recipientBalance).toStrictEqual(Cl.tuple({ shares: Cl.uint(2000) }));

      // Check sender balance
      const { result: senderBalance } = simnet.callReadOnlyFn(
        "fractional_music_rights",
        "get-share-balance",
        [Cl.uint(1), Cl.principal(artist)],
        artist
      );

      expect(senderBalance).toStrictEqual(Cl.tuple({ shares: Cl.uint(8000) }));
    });

    it("should reject transfer with insufficient balance", () => {
      const { result } = simnet.callPublicFn(
        "fractional_music_rights",
        "transfer-shares-to",
        [
          Cl.uint(1),
          Cl.principal(investor1),
          Cl.uint(20000) // More than owned
        ],
        artist
      );

      expect(result).toBeErr(Cl.uint(107)); // err-insufficient-shares
    });
  });

  describe("Statistics Tracking", () => {
    beforeEach(() => {
      // Create song and do some trades
      simnet.callPublicFn(
        "fractional_music_rights",
        "tokenize-song",
        [
          Cl.stringAscii("Stats Song"),
          Cl.stringAscii("Stats Artist"),
          Cl.stringAscii("USRC66666666"),
          Cl.uint(10000),
          Cl.uint(1),
          Cl.list([
            Cl.tuple({
              recipient: Cl.principal(artist),
              percentage: Cl.uint(100)
            })
          ]),
          Cl.stringAscii("ipfs://stats")
        ],
        artist
      );

      // Execute a trade
      simnet.callPublicFn(
        "fractional_music_rights",
        "list-shares-for-sale",
        [Cl.uint(1), Cl.uint(1000), Cl.uint(100000), Cl.uint(86400)],
        artist
      );

      simnet.callPublicFn(
        "fractional_music_rights",
        "buy-shares",
        [Cl.uint(1)],
        investor1
      );
    });

    it("should track user statistics", () => {
      const { result } = simnet.callReadOnlyFn(
        "fractional_music_rights",
        "get-user-stats",
        [Cl.principal(artist)],
        artist
      );

      expect(result).toStrictEqual(
        Cl.tuple({
          "songs-created": Cl.uint(1),
          "total-shares-owned": Cl.uint(9000), // 10000 - 1000 sold
          "total-invested": Cl.uint(0),
          "total-earned": Cl.uint(100000000), // From selling shares
          "active-listings": Cl.uint(0)
        })
      );
    });

    it("should track song statistics", () => {
      const { result } = simnet.callReadOnlyFn(
        "fractional_music_rights",
        "get-song-stats",
        [Cl.uint(1)],
        artist
      );

      const stats = result as any;
      expect(stats.data["total-trades"]).toStrictEqual(Cl.uint(1));
      expect(stats.data["total-volume"]).toStrictEqual(Cl.uint(100000000));
    });
  });

  describe("Song Status Management", () => {
    beforeEach(() => {
      simnet.callPublicFn(
        "fractional_music_rights",
        "tokenize-song",
        [
          Cl.stringAscii("Status Song"),
          Cl.stringAscii("Status Artist"),
          Cl.stringAscii("USRC77777777"),
          Cl.uint(10000),
          Cl.uint(1),
          Cl.list([
            Cl.tuple({
              recipient: Cl.principal(artist),
              percentage: Cl.uint(100)
            })
          ]),
          Cl.stringAscii("ipfs://status")
        ],
        artist
      );
    });

    it("should deactivate a song", () => {
      const { result } = simnet.callPublicFn(
        "fractional_music_rights",
        "deactivate-song",
        [Cl.uint(1)],
        artist
      );

      expect(result).toBeOk(Cl.bool(true));
    });

    it("should reactivate a deactivated song", () => {
      // First deactivate
      simnet.callPublicFn(
        "fractional_music_rights",
        "deactivate-song",
        [Cl.uint(1)],
        artist
      );

      // Then reactivate
      const { result } = simnet.callPublicFn(
        "fractional_music_rights",
        "reactivate-song",
        [Cl.uint(1)],
        artist
      );

      expect(result).toBeOk(Cl.bool(true));
    });
  });
});