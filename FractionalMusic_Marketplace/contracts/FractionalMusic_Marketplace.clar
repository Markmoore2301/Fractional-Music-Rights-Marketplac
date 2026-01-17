;; Fractional Music Rights Marketplace
;; A decentralized platform for tokenizing and trading fractional ownership of music rights

;; Constants
(define-constant contract-owner tx-sender)
(define-constant err-owner-only (err u100))
(define-constant err-not-found (err u101))
(define-constant err-unauthorized (err u102))
(define-constant err-invalid-amount (err u103))
(define-constant err-insufficient-balance (err u104))
(define-constant err-invalid-percentage (err u105))
(define-constant err-trade-expired (err u106))
(define-constant err-insufficient-shares (err u107))
(define-constant err-already-exists (err u108))
(define-constant err-invalid-price (err u109))
(define-constant err-self-trade (err u110))
(define-constant err-distribution-failed (err u111))
(define-constant err-invalid-split (err u112))

;; SIP-010 Fungible Token Trait (simplified for fractional shares)
(define-fungible-token music-shares)

;; Data Variables
(define-data-var song-nonce uint u0)
(define-data-var trade-nonce uint u0)
(define-data-var distribution-nonce uint u0)
(define-data-var platform-fee-percent uint u25) ;; 2.5% platform fee
(define-data-var current-time uint u0)
(define-data-var total-platform-fees uint u0)

;; Rights Types
(define-constant rights-master u1)
(define-constant rights-publishing u2)
(define-constant rights-mechanical u3)
(define-constant rights-performance u4)
(define-constant rights-sync u5)

;; Trade Status
(define-constant trade-active u1)
(define-constant trade-completed u2)
(define-constant trade-cancelled u3)

;; Data Maps

;; Song/Track metadata
(define-map songs
    { song-id: uint }
    {
        creator: principal,
        title: (string-ascii 100),
        artist: (string-ascii 100),
        isrc: (string-ascii 20), ;; International Standard Recording Code
        total-shares: uint,
        shares-sold: uint,
        rights-type: uint,
        royalty-split: (list 10 { recipient: principal, percentage: uint }),
        metadata-uri: (string-ascii 256),
        created-at: uint,
        total-revenue: uint,
        active: bool
    }
)

;; Track share ownership per song per user
(define-map share-balances
    { song-id: uint, owner: principal }
    { shares: uint }
)

;; Trade listings for selling shares
(define-map trade-listings
    { trade-id: uint }
    {
        song-id: uint,
        seller: principal,
        shares-amount: uint,
        price-per-share: uint,
        total-price: uint,
        expiration: uint,
        status: uint,
        created-at: uint
    }
)
;; Revenue distributions
(define-map distributions
    { distribution-id: uint }
    {
        song-id: uint,
        total-amount: uint,
        amount-per-share: uint,
        distributed-at: uint,
        source: (string-ascii 50)
    }
)

;; Track claimed distributions per user per distribution
(define-map distribution-claims
    { distribution-id: uint, claimer: principal }
    { amount-claimed: uint, claimed-at: uint }
)

;; Song statistics
(define-map song-stats
    { song-id: uint }
    {
        total-trades: uint,
        total-volume: uint,
        unique-holders: uint,
        total-distributions: uint,
        average-share-price: uint
    }
)

;; User portfolio statistics
(define-map user-stats
    { user: principal }
    {
        songs-created: uint,
        total-shares-owned: uint,
        total-invested: uint,
        total-earned: uint,
        active-listings: uint
    }
)

;; Secondary market order book (buy orders)
(define-map buy-orders
    { order-id: uint, song-id: uint }
    {
        buyer: principal,
        shares-wanted: uint,
        max-price-per-share: uint,
        expiration: uint,
        filled: uint,
        active: bool
    }
)

(define-data-var order-nonce uint u0)

;; Helper functions for time
(define-private (get-time)
    (var-get current-time)
)

(define-public (increment-time (seconds uint))
    (begin
        (var-set current-time (+ (get-time) seconds))
        (ok (get-time))
    )
)

;; Read-only functions

(define-read-only (get-song (song-id uint))
    (map-get? songs { song-id: song-id })
)

(define-read-only (get-share-balance (song-id uint) (owner principal))
    (default-to { shares: u0 }
        (map-get? share-balances { song-id: song-id, owner: owner })
    )
)

(define-read-only (get-trade-listing (trade-id uint))
    (map-get? trade-listings { trade-id: trade-id })
)

(define-read-only (get-distribution (distribution-id uint))
    (map-get? distributions { distribution-id: distribution-id })
)

(define-read-only (get-distribution-claim (distribution-id uint) (claimer principal))
    (map-get? distribution-claims { distribution-id: distribution-id, claimer: claimer })
)

(define-read-only (get-song-stats (song-id uint))
    (default-to
        { total-trades: u0, total-volume: u0, unique-holders: u0, 
          total-distributions: u0, average-share-price: u0 }
        (map-get? song-stats { song-id: song-id })
    )
)

(define-read-only (get-user-stats (user principal))
    (default-to
        { songs-created: u0, total-shares-owned: u0, total-invested: u0, 
          total-earned: u0, active-listings: u0 }
        (map-get? user-stats { user: user })
    )
)

(define-read-only (get-current-time)
    (ok (get-time))
)

(define-read-only (calculate-platform-fee (amount uint))
    (/ (* amount (var-get platform-fee-percent)) u1000)
)

(define-read-only (is-trade-expired (trade-id uint))
    (match (get-trade-listing trade-id)
        trade-data (>= (get-time) (get expiration trade-data))
        false
    )
)

(define-read-only (get-claimable-amount (distribution-id uint) (claimer principal))
    (match (get-distribution distribution-id)
        dist-data 
            (let
                (
                    (song-id (get song-id dist-data))
                    (balance (get shares (get-share-balance song-id claimer)))
                    (amount-per-share (get amount-per-share dist-data))
                    (already-claimed (match (get-distribution-claim distribution-id claimer)
                        claim-data (get amount-claimed claim-data)
                        u0
                    ))
                )
                (if (> already-claimed u0)
                    u0
                    (* balance amount-per-share)
                )
            )
        u0
    )
)

;; Public functions

;; Tokenize a song with fractional shares
(define-public (tokenize-song
    (title (string-ascii 100))
    (artist (string-ascii 100))
    (isrc (string-ascii 20))
    (total-shares uint)
    (rights-type uint)
    (royalty-split (list 10 { recipient: principal, percentage: uint }))
    (metadata-uri (string-ascii 256)))
    (let
        (
            (song-id (+ (var-get song-nonce) u1))
            (current-timestamp (get-time))
        )
        ;; Validations
        (asserts! (> total-shares u0) err-invalid-amount)
        (asserts! (<= rights-type rights-sync) err-invalid-percentage)
        (asserts! (is-valid-royalty-split royalty-split) err-invalid-split)
        
        ;; Create song record
        (map-set songs
            { song-id: song-id }
            {
                creator: tx-sender,
                title: title,
                artist: artist,
                isrc: isrc,
                total-shares: total-shares,
                shares-sold: u0,
                rights-type: rights-type,
                royalty-split: royalty-split,
                metadata-uri: metadata-uri,
                created-at: current-timestamp,
                total-revenue: u0,
                active: true
            }
        )
        
        ;; Mint all shares to creator initially
        (try! (ft-mint? music-shares total-shares tx-sender))
        
        ;; Set initial balance
        (map-set share-balances
            { song-id: song-id, owner: tx-sender }
            { shares: total-shares }
        )
        
        ;; Initialize stats
        (map-set song-stats
            { song-id: song-id }
            { total-trades: u0, total-volume: u0, unique-holders: u1,
              total-distributions: u0, average-share-price: u0 }
        )
        
        ;; Update user stats
        (update-user-songs-created tx-sender)
        
        ;; Increment nonce
        (var-set song-nonce song-id)
        
        (ok song-id)
    )
)

;; List shares for sale on secondary market
(define-public (list-shares-for-sale
    (song-id uint)
    (shares-amount uint)
    (price-per-share uint)
    (duration-seconds uint))
    (let
        (
            (song (unwrap! (get-song song-id) err-not-found))
            (trade-id (+ (var-get trade-nonce) u1))
            (current-timestamp (get-time))
            (expiration (+ current-timestamp duration-seconds))
            (total-price (* shares-amount price-per-share))
            (seller-balance (get shares (get-share-balance song-id tx-sender)))
        )
        ;; Validations
        (asserts! (>= seller-balance shares-amount) err-insufficient-shares)
        (asserts! (> price-per-share u0) err-invalid-price)
        (asserts! (> shares-amount u0) err-invalid-amount)
        (asserts! (> duration-seconds u0) err-invalid-amount)
        
        ;; Create trade listing
        (map-set trade-listings
            { trade-id: trade-id }
            {
                song-id: song-id,
                seller: tx-sender,
                shares-amount: shares-amount,
                price-per-share: price-per-share,
                total-price: total-price,
                expiration: expiration,
                status: trade-active,
                created-at: current-timestamp
            }
        )
        
        ;; Update user active listings
        (update-user-active-listings tx-sender true)
        
        ;; Increment nonce
        (var-set trade-nonce trade-id)
        
        (ok trade-id)
    )
)

;; Buy shares from a listing
(define-public (buy-shares (trade-id uint))
    (let
        (
            (trade (unwrap! (get-trade-listing trade-id) err-not-found))
            (song-id (get song-id trade))
            (seller (get seller trade))
            (buyer tx-sender)
            (shares-amount (get shares-amount trade))
            (total-price (get total-price trade))
            (platform-fee (calculate-platform-fee total-price))
            (seller-payment (- total-price platform-fee))
        )
        ;; Validations
        (asserts! (not (is-eq buyer seller)) err-self-trade)
        (asserts! (is-eq (get status trade) trade-active) err-not-found)
        (asserts! (not (is-trade-expired trade-id)) err-trade-expired)
        
        ;; Transfer payment to seller
        (try! (stx-transfer? seller-payment buyer seller))
        
        ;; Transfer platform fee
        (try! (stx-transfer? platform-fee buyer contract-owner))
        
        ;; Transfer shares
        (try! (transfer-shares song-id seller buyer shares-amount))
        
        ;; Update trade status
        (map-set trade-listings
            { trade-id: trade-id }
            (merge trade { status: trade-completed })
        )
        
        ;; Update statistics
        (update-song-trade-stats song-id total-price)
        (update-user-stats-trade buyer seller total-price shares-amount)
        (update-user-active-listings seller false)
        
        ;; Update platform fees
        (var-set total-platform-fees (+ (var-get total-platform-fees) platform-fee))
        
        (ok true)
    )
)

;; Cancel a trade listing
(define-public (cancel-listing (trade-id uint))
    (let
        (
            (trade (unwrap! (get-trade-listing trade-id) err-not-found))
        )
        ;; Only seller can cancel
        (asserts! (is-eq tx-sender (get seller trade)) err-unauthorized)
        (asserts! (is-eq (get status trade) trade-active) err-not-found)
        
        ;; Update status
        (map-set trade-listings
            { trade-id: trade-id }
            (merge trade { status: trade-cancelled })
        )
        
        ;; Update user active listings
        (update-user-active-listings tx-sender false)
        
        (ok true)
    )
)

;; Distribute revenue to shareholders
(define-public (distribute-revenue
    (song-id uint)
    (total-amount uint)
    (source (string-ascii 50)))
    (let
        (
            (song (unwrap! (get-song song-id) err-not-found))
            (distribution-id (+ (var-get distribution-nonce) u1))
            (current-timestamp (get-time))
            (total-shares (get total-shares song))
            (amount-per-share (/ total-amount total-shares))
        )
        ;; Only song creator or contract owner can distribute
        (asserts! (or 
            (is-eq tx-sender (get creator song))
            (is-eq tx-sender contract-owner)
        ) err-unauthorized)
        (asserts! (> total-amount u0) err-invalid-amount)
        
        ;; Create distribution record
        (map-set distributions
            { distribution-id: distribution-id }
            {
                song-id: song-id,
                total-amount: total-amount,
                amount-per-share: amount-per-share,
                distributed-at: current-timestamp,
                source: source
            }
        )
        
        ;; Update song total revenue
        (map-set songs
            { song-id: song-id }
            (merge song { total-revenue: (+ (get total-revenue song) total-amount) })
        )
        
        ;; Update song stats
        (update-song-distribution-stats song-id)
        
        ;; Increment nonce
        (var-set distribution-nonce distribution-id)
        
        (ok distribution-id)
    )
)

;; Claim revenue distribution
(define-public (claim-distribution (distribution-id uint))
    (let
        (
            (dist (unwrap! (get-distribution distribution-id) err-not-found))
            (song-id (get song-id dist))
            (claimer tx-sender)
            (balance (get shares (get-share-balance song-id claimer)))
            (amount-per-share (get amount-per-share dist))
            (claimable-amount (* balance amount-per-share))
            (current-timestamp (get-time))
            (already-claimed (is-some (get-distribution-claim distribution-id claimer)))
        )
        ;; Validations
        (asserts! (> balance u0) err-insufficient-balance)
        (asserts! (not already-claimed) err-already-exists)
        (asserts! (> claimable-amount u0) err-invalid-amount)
        
        ;; Transfer funds to claimer
        (try! (as-contract (stx-transfer? claimable-amount tx-sender claimer)))
        
        ;; Record claim
        (map-set distribution-claims
            { distribution-id: distribution-id, claimer: claimer }
            { amount-claimed: claimable-amount, claimed-at: current-timestamp }
        )
        
        ;; Update user stats
        (update-user-earnings claimer claimable-amount)
        
        (ok claimable-amount)
    )
)

;; Transfer shares between users
(define-public (transfer-shares-to
    (song-id uint)
    (recipient principal)
    (amount uint))
    (let
        (
            (sender tx-sender)
        )
        (try! (transfer-shares song-id sender recipient amount))
        (ok true)
    )
)

;; Update song metadata
(define-public (update-song-metadata
    (song-id uint)
    (new-metadata-uri (string-ascii 256)))
    (let
        (
            (song (unwrap! (get-song song-id) err-not-found))
        )
        (asserts! (is-eq tx-sender (get creator song)) err-unauthorized)
        
        (map-set songs
            { song-id: song-id }
            (merge song { metadata-uri: new-metadata-uri })
        )
        
        (ok true)
    )
)

;; Deactivate a song (stop trading)
(define-public (deactivate-song (song-id uint))
    (let
        (
            (song (unwrap! (get-song song-id) err-not-found))
        )
        (asserts! (is-eq tx-sender (get creator song)) err-unauthorized)
        
        (map-set songs
            { song-id: song-id }
            (merge song { active: false })
        )
        
        (ok true)
    )
)

;; Reactivate a song
(define-public (reactivate-song (song-id uint))
    (let
        (
            (song (unwrap! (get-song song-id) err-not-found))
        )
        (asserts! (is-eq tx-sender (get creator song)) err-unauthorized)
        
        (map-set songs
            { song-id: song-id }
            (merge song { active: true })
        )
        
        (ok true)
    )
)

;; Admin function to set platform fee
(define-public (set-platform-fee (new-fee uint))
    (begin
        (asserts! (is-eq tx-sender contract-owner) err-owner-only)
        (asserts! (<= new-fee u100) err-invalid-percentage) ;; Max 10% fee
        (var-set platform-fee-percent new-fee)
        (ok true)
    )
)

;; Admin function to withdraw platform fees
(define-public (withdraw-platform-fees (amount uint))
    (let
        (
            (available-fees (var-get total-platform-fees))
        )
        (asserts! (is-eq tx-sender contract-owner) err-owner-only)
        (asserts! (<= amount available-fees) err-insufficient-balance)
        
        (try! (as-contract (stx-transfer? amount tx-sender contract-owner)))
        (var-set total-platform-fees (- available-fees amount))
        
        (ok true)
    )
)

;; Private helper functions

(define-private (transfer-shares
    (song-id uint)
    (sender principal)
    (recipient principal)
    (amount uint))
    (let
        (
            (sender-balance (get shares (get-share-balance song-id sender)))
            (recipient-balance (get shares (get-share-balance song-id recipient)))
        )
        ;; Validate sender has enough shares
        (asserts! (>= sender-balance amount) err-insufficient-shares)
        
        ;; Update sender balance
        (map-set share-balances
            { song-id: song-id, owner: sender }
            { shares: (- sender-balance amount) }
        )
        
        ;; Update recipient balance
        (map-set share-balances
            { song-id: song-id, owner: recipient }
            { shares: (+ recipient-balance amount) }
        )
        
        ;; Transfer fungible tokens
        (ft-transfer? music-shares amount sender recipient)
    )
)

(define-private (is-valid-royalty-split 
    (split (list 10 { recipient: principal, percentage: uint })))
    (let
        (
            (total-percentage (fold sum-percentages split u0))
        )
        (is-eq total-percentage u100)
    )
)

(define-private (sum-percentages 
    (item { recipient: principal, percentage: uint })
    (sum uint))
    (+ sum (get percentage item))
)

(define-private (update-user-songs-created (user principal))
    (let
        (
            (stats (get-user-stats user))
        )
        (map-set user-stats
            { user: user }
            (merge stats { songs-created: (+ (get songs-created stats) u1) })
        )
    )
)

(define-private (update-user-active-listings (user principal) (increment bool))
    (let
        (
            (stats (get-user-stats user))
            (current (get active-listings stats))
        )
        (map-set user-stats
            { user: user }
            (merge stats { 
                active-listings: (if increment (+ current u1) (- current u1))
            })
        )
    )
)

(define-private (update-user-stats-trade
    (buyer principal)
    (seller principal)
    (price uint)
    (shares uint))
    (let
        (
            (buyer-stats (get-user-stats buyer))
            (seller-stats (get-user-stats seller))
        )
        ;; Update buyer stats
        (map-set user-stats
            { user: buyer }
            (merge buyer-stats {
                total-shares-owned: (+ (get total-shares-owned buyer-stats) shares),
                total-invested: (+ (get total-invested buyer-stats) price)
            })
        )
        
        ;; Update seller stats
        (map-set user-stats
            { user: seller }
            (merge seller-stats {
                total-shares-owned: (- (get total-shares-owned seller-stats) shares),
                total-earned: (+ (get total-earned seller-stats) price)
            })
        )
    )
)

(define-private (update-song-trade-stats (song-id uint) (volume uint))
    (let
        (
            (stats (get-song-stats song-id))
            (new-trades (+ (get total-trades stats) u1))
            (new-volume (+ (get total-volume stats) volume))
            (new-avg (/ new-volume new-trades))
        )
        (map-set song-stats
            { song-id: song-id }
            (merge stats {
                total-trades: new-trades,
                total-volume: new-volume,
                average-share-price: new-avg
            })
        )
    )
)

(define-private (update-song-distribution-stats (song-id uint))
    (let
        (
            (stats (get-song-stats song-id))
        )
        (map-set song-stats
            { song-id: song-id }
            (merge stats {
                total-distributions: (+ (get total-distributions stats) u1)
            })
        )
    )
)

(define-private (update-user-earnings (user principal) (amount uint))
    (let
        (
            (stats (get-user-stats user))
        )
        (map-set user-stats
            { user: user }
            (merge stats {
                total-earned: (+ (get total-earned stats) amount)
            })
        )
    )
)