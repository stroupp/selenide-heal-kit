package demo.bff;

@FeignClient(name = "limit-service")
public interface LimitClient {
    @GetMapping("/internal/customers/{id}/limits")
    LimitView limits(@PathVariable("id") String id);

    @PostMapping("/internal/limits/update")
    void update(LimitRequest request);
}
