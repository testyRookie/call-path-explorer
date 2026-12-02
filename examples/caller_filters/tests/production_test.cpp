#include "../target.h"

int test_caller(int value) {
    return filter_target(value) + filter_target(value + 1);
}
