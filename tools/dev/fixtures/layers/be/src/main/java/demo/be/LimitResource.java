package demo.be;

@RestController
@RequestMapping("/internal")
public class LimitResource {
    private final LimitService limitService;

    @GetMapping("/customers/{id}/limits")
    public LimitView limits(@PathVariable String id) {
        return limitService.read(id);
    }

    @PostMapping("/limits/update")
    public void update(@RequestBody LimitRequest request) {
        limitService.apply(request);
    }
}
