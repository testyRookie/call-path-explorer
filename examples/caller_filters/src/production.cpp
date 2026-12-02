#include "../target.h"

int filter_target(int value) {
    return value + 1;
}

int production_caller(int value) {
    return filter_target(value);
}
