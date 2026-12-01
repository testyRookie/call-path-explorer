int leaf(int value) { return value + 1; }

int middle(int value) { return leaf(value); }

int top(int value) { return middle(value); }

int main() { return top(0) == 1 ? 0 : 1; }
