/// Creator-scoped registry in the existing receipt_log package.
module receipt_log::rights {
    use std::signer;
    use std::string::{Self, String};
    use aptos_std::table::{Self, Table};
    use aptos_framework::timestamp;
    use aptos_framework::event;

    struct Registry has key { works: Table<String, Work> }
    struct Work has store {
        fingerprint: String, metadata: String, latest: u64,
        versions: Table<u64, Terms>, grants: Table<String, Grant>,
        busy_until: u64, exclusive_until: u64
    }
    struct Terms has store, copy, drop {
        digest: String, instant: bool, exclusive: bool, days: u64
    }
    struct Grant has store {
        recipient: address, version: u64, scope: String, status: u8
    }
    #[event]
    struct Recorded has drop, store {
        kind: u8, creator: address, art: String, version: u64, digest: String,
        reference: String, recipient: address, scope: String, instant: bool,
        exclusive: bool, days: u64, at: u64
    }

    /// 0 register, 1 publish, 2 request, 3 instant issue, 4 approve, 5 reject.
    public entry fun record(
        account: &signer, kind: u8, creator: address, art: String,
        version: u64, digest: String, reference: String, recipient: address,
        scope: String, instant: bool, exclusive: bool, days: u64
    ) acquires Registry {
        let sender = signer::address_of(account);
        let at = timestamp::now_seconds();
        assert!(kind <= 5 && string::length(&art) == 36 && string::length(&digest) == 64, 1);
        assert!(days <= 36500 && string::length(&scope) <= 64, 2);
        if (kind == 2 || kind == 3) {
            assert!(sender == recipient && recipient != creator, 3);
        } else { assert!(sender == creator, 4) };
        if (kind == 0 && !exists<Registry>(creator)) {
            move_to(account, Registry { works: table::new() });
        };
        let registry = borrow_global_mut<Registry>(creator);
        if (kind == 0) {
            assert!(version == 0 && string::length(&reference) == 64, 5);
            table::add(&mut registry.works, art, Work {
                fingerprint: digest, metadata: reference, latest: 0,
                versions: table::new(), grants: table::new(), busy_until: 0, exclusive_until: 0
            });
        } else {
            let work = table::borrow_mut(&mut registry.works, art);
            let terms = Terms { digest, instant, exclusive, days };
            if (kind == 1) {
                assert!(version == work.latest + 1 && reference == art, 6);
                work.latest = version;
                table::add(&mut work.versions, version, terms);
            } else {
                assert!(*table::borrow(&work.versions, version) == terms, 7);
                assert!(string::length(&reference) == 36, 8);
                if (kind <= 3) {
                    assert!(version == work.latest, 9);
                    if (kind == 3) { assert!(instant && string::length(&scope) == 0, 10) };
                    table::add(&mut work.grants, reference, Grant { recipient, version, scope, status: kind });
                } else {
                    let grant = table::borrow_mut(&mut work.grants, reference);
                    assert!(grant.status == 2 && grant.recipient == recipient &&
                        grant.version == version && grant.scope == scope, 11);
                    grant.status = kind;
                };
                if (kind == 3 || kind == 4) {
                    assert!(at >= work.exclusive_until && (!exclusive || at >= work.busy_until), 12);
                    let end = if (days == 0) 18446744073709551615 else at + days * 86400;
                    if (exclusive) { work.exclusive_until = end };
                    if (end > work.busy_until) { work.busy_until = end };
                };
            };
        };
        event::emit(Recorded { kind, creator, art, version, digest, reference, recipient,
            scope, instant, exclusive, days, at });
    }
}
