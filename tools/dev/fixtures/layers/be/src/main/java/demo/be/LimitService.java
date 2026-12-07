package demo.be;

@Service
public class LimitService {
    public LimitView read(String id) {
        return jdbcTemplate.queryForObject("SELECT AMOUNT FROM CARD_LIMIT WHERE CUSTOMER_ID = ?", mapper, id);
    }

    public void apply(LimitRequest request) {
        if (request.amount() < 0) {
            throw new IllegalArgumentException("NEGATIVE_LIMIT");
        }
        jdbcTemplate.update("UPDATE CARD_LIMIT SET AMOUNT = ? WHERE CUSTOMER_ID = ?", request.amount(), request.customerId());
    }
}
