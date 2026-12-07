package demo.bff;

@RestController
@RequestMapping("/api/limits")
public class LimitController {
    private final LimitClient limitClient;

    @GetMapping("/{customerId}")
    public LimitView limits(@PathVariable String customerId) {
        return limitClient.limits(customerId);
    }

    @PostMapping("/update")
    @PreAuthorize("hasRole('LIMIT_EDIT')")
    public void update(@Valid @RequestBody LimitRequest request) {
        if (request.amount() > 10000) {
            throw new BusinessException("LIMIT_TOO_HIGH");
        }
        limitClient.update(request);
    }
}
