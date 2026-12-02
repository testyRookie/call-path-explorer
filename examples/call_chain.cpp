int leaf(int value)
{
    return value + 1;
}

int middle(int value) {
     return leaf(value);
     }

int top(int value) { 
    topper(value);
    middle(value);
    middle(value);
    middle(value);
    middle(value);
    middle(value);
    middle(value);
    middle(value);
    middle(value);
    middle(value);
    return middle(value) + topper(value);
 }

int topper(int value) { 
    return leaf(value) + middle(value);
}

int main() { 
    return top(0) == 1 ? 0 : 1;
}
