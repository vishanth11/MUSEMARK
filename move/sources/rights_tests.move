#[test_only]
module receipt_log::rights_tests {
    use aptos_framework::timestamp;
    use receipt_log::rights;
    use std::string::utf8;

    fun run(s: &signer, kind: u8, v: u64, instant: bool) {
        let id = utf8(b"11111111-1111-1111-1111-111111111111");
        let hash = utf8(b"1234567890abcdef1234567890abcdef1234567890abcdef1234567890abcdef");
        rights::record(s, kind, @0xa, id, v, hash, if (kind == 0) hash else id, @0xb, utf8(b""), instant, false, 0)
    }

    #[test(framework=@0x1, artist=@0xa, customer=@0xb)]
    fun approval(framework: signer, artist: signer, customer: signer) {
        timestamp::set_time_has_started_for_testing(&framework);
        run(&artist,0,0,false);
        run(&artist,1,1,false);
        run(&customer,2,1,false);
        run(&artist,1,2,true);
        run(&artist,4,1,false);
    }

    #[test(framework=@0x1, artist=@0xa, customer=@0xb)]
    fun instant(framework: signer, artist: signer, customer: signer) {
        timestamp::set_time_has_started_for_testing(&framework);
        run(&artist,0,0,false);
        run(&artist,1,1,true);
        run(&customer,3,1,true);
    }

    #[test(framework=@0x1, artist=@0xa, customer=@0xb)]
    #[expected_failure(abort_code=4,location=receipt_log::rights)]
    fun forged(framework: signer, artist: signer, customer: signer) {
        timestamp::set_time_has_started_for_testing(&framework);
        run(&artist,0,0,false);
        run(&customer,1,1,true);
    }
}
